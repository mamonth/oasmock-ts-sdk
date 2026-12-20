/*
Scenario: Management stream lifecycle and envelope dispatch
Given a ManagementStream with an injected WebSocket factory
When handlers subscribe/unsubscribe and envelopes arrive
Then the socket connects lazily, dispatches to matching handlers, and closes when idle
*/

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MOCK_PATH_SUFFIX } from '../constants';
import { OASMockValidationError } from '../errors';
import {
  NORMAL_CLOSE_CODE,
  RECONNECT_BASE_DELAY_MS,
  RECONNECT_MAX_DELAY_MS,
  SLOW_SUBSCRIBER_CLOSE_CODE,
  SLOW_SUBSCRIBER_MIN_RECONNECT_DELAY_MS,
} from '../internal/stream/reconnect-policy';
import { captureError } from '../test-support/errors';
import type {
  IManageEnvelope,
  IStreamDebugRecord,
  IStreamFilters,
  TStreamDebugLogger,
  TWebSocketFactory,
  WebSocketLike,
} from '../types';
import { ManagementStream } from './mock-sdk-stream';

const STREAM_HOST = 'localhost:19191';
const STREAM_PATH = `${MOCK_PATH_SUFFIX}/stream`;
const STREAM_URL = `ws://${STREAM_HOST}${STREAM_PATH}`;
const streamUrl = (query: string): string => `${STREAM_URL}?${query}`;

const RECONNECT_BACKOFF_DELAYS = [
  RECONNECT_BASE_DELAY_MS,
  RECONNECT_BASE_DELAY_MS * 2,
  RECONNECT_BASE_DELAY_MS * 4,
  RECONNECT_BASE_DELAY_MS * 8,
  RECONNECT_BASE_DELAY_MS * 16,
  RECONNECT_BASE_DELAY_MS * 32,
  RECONNECT_MAX_DELAY_MS,
  RECONNECT_MAX_DELAY_MS,
];

class FakeSocket implements WebSocketLike {
  readonly url: string;
  closed = false;
  closeError?: Error;
  private readonly listeners = new Map<string, Set<(event: unknown) => void>>();

  constructor(url: string) {
    this.url = url;
  }

  addEventListener(type: string, listener: (event: unknown) => void): void {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
  }

  emit(type: string, event: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }

  close(): void {
    this.closed = true;
    if (this.closeError) throw this.closeError;
  }
}

const sockets: FakeSocket[] = [];

function createSocket(url: string): FakeSocket {
  const socket = new FakeSocket(url);
  sockets.push(socket);
  return socket;
}

function socketAt(index: number): FakeSocket {
  const socket = sockets[index];
  if (!socket) {
    throw new Error(`Expected socket at index ${index}`);
  }
  return socket;
}

interface IStreamHooks {
  onError?: (error: Error) => void;
  onDebug?: TStreamDebugLogger;
  wsFactory?: TWebSocketFactory;
}

interface IEnvelopeCollector {
  received: IManageEnvelope[];
  handler: (envelope: IManageEnvelope) => void;
}

function collectEnvelopes(): IEnvelopeCollector {
  const received: IManageEnvelope[] = [];
  return {
    received,
    handler: (envelope) => {
      received.push(envelope);
    },
  };
}

interface IStreamHarness {
  stream: ManagementStream;
  errors: Error[];
  debugRecords: IStreamDebugRecord[];
}

function createStreamWithHooks(hooks: IStreamHooks = {}): IStreamHarness {
  const errors: Error[] = [];
  const debugRecords: IStreamDebugRecord[] = [];
  const stream = new ManagementStream(
    STREAM_URL,
    hooks.wsFactory ?? createSocket,
    (error) => {
      errors.push(error);
      hooks.onError?.(error);
    },
    (record) => {
      debugRecords.push(record);
      hooks.onDebug?.(record);
    }
  );
  return { stream, errors, debugRecords };
}

function emitRaw(socket: FakeSocket, data: unknown): void {
  socket.emit('message', { data });
}

function emitJson(socket: FakeSocket, envelope: unknown): void {
  emitRaw(socket, JSON.stringify(envelope));
}

describe('ManagementStream', () => {
  let stream: ManagementStream;

  beforeEach(() => {
    sockets.length = 0;
    stream = createStreamWithHooks().stream;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /*
  Scenario: Opening the socket lazily on first subscription
  Given no subscriptions
  When an event handler is subscribed
  Then a socket opens with the event-name glob filter
  */
  it('should open lazily with event glob filter', () => {
    stream.onEventName('user.created', () => {});

    expect(sockets).toHaveLength(1);
    expect(socketAt(0)).toBeDefined();
    expect(socketAt(0).url).toBe(streamUrl('events=user.created&types=event'));
  });

  /*
  Scenario: Dispatching matching event envelopes
  Given a subscription to 'user.created'
  When an event envelope with that name arrives
  Then the handler is invoked
  */
  it('should dispatch matching event envelopes', () => {
    const { received, handler } = collectEnvelopes();
    stream.onEventName('user.created', handler);

    const socket = socketAt(0);
    socket.emit('message', {
      data: JSON.stringify({ type: 'event', ts: 1, event: { name: 'user.created' } }),
    });

    expect(received).toEqual([expect.objectContaining({ type: 'event' })]);
  });

  /*
  Scenario: Filtering out non-matching event envelopes
  Given a subscription to 'user.created'
  When another event envelope arrives
  Then the handler is not invoked
  */
  it('should not dispatch non-matching event names', () => {
    const { received, handler } = collectEnvelopes();
    stream.onEventName('user.created', handler);

    socketAt(0).emit('message', {
      data: JSON.stringify({ type: 'event', event: { name: 'user.other' } }),
    });

    expect(received).toEqual([]);
  });

  /*
  Scenario: Wildcard event subscription
  Given a subscription to ANY
  When any event envelope arrives
  Then the handler is invoked and the socket has no events filter
  */
  it('should dispatch all events for ANY', () => {
    const { received, handler } = collectEnvelopes();
    stream.onEventName('*', handler);

    expect(socketAt(0).url).toBe(streamUrl('types=event'));

    socketAt(0).emit('message', {
      data: JSON.stringify({ type: 'event', event: { name: 'anything' } }),
    });

    expect(received).toEqual([expect.objectContaining({ type: 'event' })]);
  });

  /*
  Scenario: Glob matching in event subscription
  Given a subscription to 'user.*'
  When an event with matching prefix arrives
  Then the handler is invoked
  */
  it('should support glob event names', () => {
    const { received, handler } = collectEnvelopes();
    stream.onEventName('user.*', handler);

    socketAt(0).emit('message', {
      data: JSON.stringify({ type: 'event', event: { name: 'user.created' } }),
    });

    expect(received).toEqual([expect.objectContaining({ type: 'event' })]);
  });

  /*
  Scenario: Dispatching type-based envelopes
  Given a push type subscription
  When a push envelope and an event envelope arrive
  Then only the push handler is invoked
  */
  it('should dispatch type envelope subscriptions', () => {
    const { received: pushReceived, handler: pushHandler } = collectEnvelopes();
    stream.onEnvelopeType('push', pushHandler);

    socketAt(0).emit('message', {
      data: JSON.stringify({ type: 'push', push: { channel: 'c' } }),
    });
    socketAt(0).emit('message', {
      data: JSON.stringify({ type: 'event', event: { name: 'x' } }),
    });

    expect(pushReceived).toEqual([expect.objectContaining({ type: 'push' })]);
  });

  /*
  Scenario: Closing the socket when the last handler is removed
  Given an active event subscription
  When the unsubscribe function is invoked
  Then the socket is closed
  */
  it('should close when last handler unsubscribes', () => {
    const off = stream.onEventName('user.created', () => {});
    const socket = socketAt(0);

    off();

    expect(socket.closed).toBe(true);
  });

  /*
  Scenario: Opening separate connections for different filter sets
  Given an open socket filtered to 'user.created'
  When a new event name is subscribed
  Then a second socket opens with its own filter and the first stays open
  */
  it('should open separate connections for different filter sets', () => {
    stream.onEventName('user.created', () => {});
    const first = socketAt(0);

    stream.onEventName('user.updated', () => {});

    expect(sockets).toHaveLength(2);
    expect(first.closed).toBe(false);
    expect(socketAt(1).url).toBe(streamUrl('events=user.updated&types=event'));
  });

  /*
  Scenario: Reconnecting after an unexpected close
  Given an open subscription
  When the socket closes unexpectedly
  Then a new socket opens after the reconnect delay
  */
  it('should reconnect after unexpected close', () => {
    vi.useFakeTimers();
    stream.onEventName('user.created', () => {});
    const first = socketAt(0);

    first.emit('close', {});

    expect(sockets).toHaveLength(1);

    vi.advanceTimersByTime(RECONNECT_BASE_DELAY_MS);

    expect(sockets).toHaveLength(2);
    expect(socketAt(1).url).toContain('events=user.created');
  });

  /*
  Scenario: Reporting invalid JSON frames through the debug hook without dropping dispatch
  Given an active push subscription with onStreamError and onStreamDebug hooks
  When a non-JSON message arrives and then a valid push arrives
  Then the debug hook receives an invalid-json record, the error hook is not called,
  the socket stays open, and the valid push is dispatched
  */
  it('should report invalid JSON messages through the debug hook and keep dispatching', () => {
    const { stream: debugStream, errors, debugRecords } = createStreamWithHooks();
    const { received, handler } = collectEnvelopes();
    debugStream.subscribe({ types: 'push' }, handler);

    const socket = socketAt(0);
    expect(() => emitRaw(socket, 'not-json')).not.toThrow();

    expect(received).toEqual([]);
    expect(errors).toEqual([]);
    expect(debugRecords).toEqual([
      expect.objectContaining({
        event: 'inbound-frame-ignored',
        reason: 'invalid-json',
        message: expect.any(String),
        data: 'not-json',
        error: expect.any(Error),
      }),
    ]);
    expect(socket.closed).toBe(false);

    emitJson(socket, { type: 'push', push: { channel: 'c' } });
    expect(received).toEqual([expect.objectContaining({ type: 'push' })]);
  });

  /*
  Scenario: Reporting non-string frame data through the debug hook
  Given an active push subscription with onStreamError and onStreamDebug hooks
  When a frame event with non-string data arrives
  Then the debug hook receives an unsupported-data record and the error hook is not called
  */
  it('should report non-string frame data through the debug hook', () => {
    const { stream: debugStream, errors, debugRecords } = createStreamWithHooks();
    const { received, handler } = collectEnvelopes();
    debugStream.subscribe({ types: 'push' }, handler);

    const socket = socketAt(0);
    const data = { type: 'push', push: { channel: 'c' } };
    expect(() => emitRaw(socket, data)).not.toThrow();

    expect(received).toEqual([]);
    expect(errors).toEqual([]);
    expect(debugRecords).toEqual([
      expect.objectContaining({
        event: 'inbound-frame-ignored',
        reason: 'unsupported-data',
        message: expect.any(String),
        data,
      }),
    ]);
    expect(socket.closed).toBe(false);
  });

  /*
  Scenario: Reporting malformed JSON-valid frames through the debug hook without dropping dispatch
  Given an active push subscription with onStreamError and onStreamDebug hooks
  When a malformed JSON-valid frame arrives
  Then the debug hook receives an invalid-envelope record, the error hook is not called,
  the socket stays open, and a later valid push is dispatched
  */
  it.each<[string, string]>([
    ['null', 'null'],
    ['scalar', '42'],
    ['array', '[]'],
    ['missing response payload', '{"type":"response"}'],
    ['missing event payload', '{"type":"event"}'],
    ['unknown type', '{"type":"unknown"}'],
    ['non-object payload', '{"type":"push","push":"x"}'],
  ])('should report malformed %s frames through the debug hook and keep dispatching', (_name, payload) => {
    const { stream: debugStream, errors, debugRecords } = createStreamWithHooks();
    const { received, handler } = collectEnvelopes();
    debugStream.subscribe({ types: 'push' }, handler);

    const socket = socketAt(0);
    expect(() => emitRaw(socket, payload)).not.toThrow();
    expect(received).toEqual([]);
    expect(errors).toEqual([]);
    expect(debugRecords).toEqual([
      expect.objectContaining({
        event: 'inbound-frame-ignored',
        reason: 'invalid-envelope',
        message: expect.any(String),
        data: JSON.parse(payload),
      }),
    ]);
    expect(socket.closed).toBe(false);

    emitJson(socket, { type: 'push', push: { channel: 'c' } });

    expect(received).toEqual([expect.objectContaining({ type: 'push' })]);
  });

  /*
  Scenario: Reporting repeated malformed frames through the debug hook
  Given an active push subscription with onStreamError and onStreamDebug hooks
  When invalid JSON, invalid envelope, and non-string data frames arrive in sequence
  Then each ignored frame emits its own debug record and the error hook is not called
  */
  it('should report repeated malformed frames through the debug hook', () => {
    const { stream: debugStream, errors, debugRecords } = createStreamWithHooks();
    debugStream.subscribe({ types: 'push' }, () => {});

    const socket = socketAt(0);
    emitRaw(socket, 'still-not-json');
    emitJson(socket, { type: 'response' });
    emitRaw(socket, 42);

    expect(errors).toEqual([]);
    expect(debugRecords.map(({ reason }) => reason)).toEqual([
      'invalid-json',
      'invalid-envelope',
      'unsupported-data',
    ]);
  });

  /*
  Scenario: Ignoring exceptions thrown by the onStreamDebug hook
  Given an onStreamDebug hook that throws and an active subscription
  When a malformed frame arrives and then a valid frame arrives
  Then no exception escapes and the valid frame is still dispatched
  */
  it('should ignore exceptions thrown by the onStreamDebug hook', () => {
    const {
      stream: debugStream,
      errors,
      debugRecords,
    } = createStreamWithHooks({
      onDebug: () => {
        throw new Error('debug boom');
      },
    });
    const { received, handler } = collectEnvelopes();
    debugStream.subscribe({ types: 'push' }, handler);

    const socket = socketAt(0);
    expect(() => emitRaw(socket, 'not-json')).not.toThrow();
    expect(debugRecords).toHaveLength(1);
    expect(errors).toEqual([]);

    emitJson(socket, { type: 'push', push: { channel: 'c' } });
    expect(received).toHaveLength(1);
  });

  /*
  Scenario: Dispatching the subscribed control frame
  Given a subscription to subscribed
  When the server sends the subscribed control frame
  Then only the subscribed handler is invoked
  */
  it('should dispatch subscribed control frames', () => {
    const { received: readyReceived, handler: readyHandler } = collectEnvelopes();
    const { received: domainReceived, handler: domainHandler } = collectEnvelopes();
    stream.subscribe({ types: ['subscribed'] }, readyHandler);
    stream.subscribe({ types: ['request'] }, domainHandler);

    socketAt(0).emit('message', {
      data: JSON.stringify({ type: 'subscribed', ts: 1 }),
    });
    socketAt(1).emit('message', {
      data: JSON.stringify({ type: 'subscribed', ts: 1 }),
    });

    expect(readyReceived).toEqual([expect.objectContaining({ type: 'subscribed', ts: 1 })]);
    expect(domainReceived).toEqual([]);
  });

  /*
  Scenario: Dispatching subscribed control frames to wildcard type filters
  Given subscriptions using '*' and ['*'] type wildcards
  When the server sends the subscribed control frame
  Then both wildcard handlers receive it
  */
  it('should dispatch subscribed control frames to wildcard type filters', () => {
    const { received: scalarReceived, handler: scalarWildcardHandler } = collectEnvelopes();
    const { received: arrayReceived, handler: arrayWildcardHandler } = collectEnvelopes();
    stream.subscribe({ types: '*' }, scalarWildcardHandler);
    stream.subscribe({ types: ['*'] }, arrayWildcardHandler);

    socketAt(0).emit('message', {
      data: JSON.stringify({ type: 'subscribed', ts: 1 }),
    });

    expect(scalarReceived).toEqual([expect.objectContaining({ type: 'subscribed' })]);
    expect(arrayReceived).toEqual([expect.objectContaining({ type: 'subscribed' })]);
  });

  /*
  Scenario: Dispatching subscribed control frames when subscribed is combined with another type
  Given a subscription whose type filter includes subscribed and request
  When the subscribed control frame and a request envelope arrive
  Then the handler receives both frames
  */
  it('should dispatch subscribed control frames when combined with domain types', () => {
    const { received, handler } = collectEnvelopes();
    stream.subscribe({ types: ['subscribed', 'request'] }, handler);

    socketAt(0).emit('message', {
      data: JSON.stringify({ type: 'subscribed', ts: 1 }),
    });
    socketAt(0).emit('message', {
      data: JSON.stringify({
        type: 'request',
        request: { action: 'accepted', requestId: 'r1', method: 'GET' },
      }),
    });

    expect(received.map(({ type }) => type)).toEqual(['subscribed', 'request']);
  });

  /*
  Scenario: Not dispatching subscribed control frames when types are omitted
  Given a subscription filter without a types field
  When the server sends the subscribed control frame
  Then the handler is not invoked
  */
  it('should not dispatch subscribed control frames when types are omitted', () => {
    const { received, handler } = collectEnvelopes();
    stream.subscribe({ methods: 'GET' }, handler);

    socketAt(0).emit('message', {
      data: JSON.stringify({ type: 'subscribed', ts: 1 }),
    });

    expect(received).toEqual([]);
  });

  /*
  Scenario: Replaying the stored subscribed frame to a late subscriber
  Given a ready filter connection that has received its subscribed control frame
  When a matching subscription is added later
  Then the late handler receives the stored subscribed frame on the microtask
  */
  it.each<[string, IStreamFilters, IStreamFilters]>([
    ['wildcard subscriber', { types: '*' }, { types: ['*'] }],
    ['matching subscriber', { types: ['push', 'subscribed'] }, { types: ['push', 'subscribed'] }],
  ])('should replay the stored subscribed frame to a late %s', async (_name, initialFilter, lateFilter) => {
    stream.subscribe(initialFilter, () => {});
    const subscribedEnvelope = { type: 'subscribed', ts: 1 };
    emitJson(socketAt(0), subscribedEnvelope);

    const { received: lateReceived, handler: lateHandler } = collectEnvelopes();
    stream.subscribe(lateFilter, lateHandler);

    expect(lateReceived).toEqual([]);
    await Promise.resolve();
    expect(lateReceived).toEqual([subscribedEnvelope]);
  });

  /*
  Scenario: Rejecting invalid or malformed stream filters before connecting
  Given a ManagementStream and invalid runtime filter inputs
  When subscribe is called
  Then OASMockValidationError is thrown and no socket is opened
  */
  it.each<[string, unknown]>([
    ['null', null],
    ['non-object', 'push'],
    ['non-string type entry', { types: [1] }],
    ['invalid field-map value', { bodyFields: { kind: 1 } }],
    ['non-integer response code', { responseCodes: [200.5] }],
    ['unknown protocol', { protocols: ['ftp'] }],
    ['unknown filter key', { type: 'request' }],
    ['unknown filter key with undefined value', { foo: undefined }],
  ])('should reject %s filters before connecting', (_name, filters) => {
    const error = captureError(() => {
      // @ts-expect-error intentionally invalid runtime filters
      return stream.subscribe(filters, () => {});
    });

    expect(error).toBeInstanceOf(OASMockValidationError);
    expect(sockets).toHaveLength(0);
  });

  /*
  Scenario: Filtering request and response envelopes by methods and protocols
  Given a filter object for request/response envelopes
  When matching and non-matching envelopes arrive
  Then only matching envelopes are dispatched
  */
  it('should filter request and response envelopes by method and protocol', () => {
    const { received, handler } = collectEnvelopes();
    stream.subscribe(
      { types: ['request', 'response'], methods: 'POST', protocols: 'http' },
      handler
    );

    socketAt(0).emit('message', {
      data: JSON.stringify({
        type: 'request',
        seq: 1,
        request: { action: 'accepted', requestId: 'r1', method: 'POST', protocol: 'http' },
      }),
    });
    socketAt(0).emit('message', {
      data: JSON.stringify({
        type: 'response',
        seq: 2,
        response: { action: 'sent', requestId: 'r1', statusCode: 201 },
      }),
    });
    socketAt(0).emit('message', {
      data: JSON.stringify({
        type: 'request',
        seq: 3,
        request: { action: 'accepted', requestId: 'r2', method: 'GET', protocol: 'http' },
      }),
    });

    expect(received.map(({ type }) => type)).toEqual(['request', 'response']);
  });

  /*
  Scenario: Filtering channel-bearing envelopes by channel globs
  Given a channel glob filter
  When push envelopes on matching and non-matching channels arrive
  Then only the matching channel is dispatched
  */
  it('should filter channel-bearing envelopes by channel glob', () => {
    const { received, handler } = collectEnvelopes();
    stream.subscribe({ types: 'push', channels: '/schema/*' }, handler);

    socketAt(0).emit('message', {
      data: JSON.stringify({ type: 'push', seq: 1, push: { channel: '/schema/a' } }),
    });
    socketAt(0).emit('message', {
      data: JSON.stringify({ type: 'push', seq: 2, push: { channel: '/other/a' } }),
    });

    expect(received).toEqual([
      expect.objectContaining({
        type: 'push',
        push: expect.objectContaining({ channel: '/schema/a' }),
      }),
    ]);
  });

  /*
  Scenario: Enforcing differing response methods across subscriptions
  Given two response subscriptions filtered by GET and POST
  When each opens its own exact-filter connection and correlated envelopes arrive
  Then each handler sees only its method's response
  */
  it('should enforce differing response methods across subscriptions', () => {
    const { received: getReceived, handler: getHandler } = collectEnvelopes();
    const { received: postReceived, handler: postHandler } = collectEnvelopes();
    stream.subscribe({ types: 'response', methods: 'GET' }, getHandler);
    stream.subscribe({ types: 'response', methods: 'POST' }, postHandler);

    const getSocket = socketAt(0);
    const postSocket = socketAt(1);
    expect(getSocket.url).toBe(streamUrl('types=response.*,request.*&methods=GET'));
    expect(postSocket.url).toBe(streamUrl('types=response.*,request.*&methods=POST'));

    getSocket.emit('message', {
      data: JSON.stringify({
        type: 'request',
        seq: 1,
        request: { action: 'accepted', requestId: 'r1', method: 'GET', path: '/a' },
      }),
    });
    getSocket.emit('message', {
      data: JSON.stringify({
        type: 'response',
        seq: 2,
        response: { action: 'sent', requestId: 'r1' },
      }),
    });
    postSocket.emit('message', {
      data: JSON.stringify({
        type: 'request',
        seq: 3,
        request: { action: 'accepted', requestId: 'r2', method: 'POST', path: '/b' },
      }),
    });
    postSocket.emit('message', {
      data: JSON.stringify({
        type: 'response',
        seq: 4,
        response: { action: 'sent', requestId: 'r2' },
      }),
    });

    expect(getReceived).toEqual([
      expect.objectContaining({
        type: 'response',
        response: expect.objectContaining({ requestId: 'r1' }),
      }),
    ]);
    expect(postReceived).toEqual([
      expect.objectContaining({
        type: 'response',
        response: expect.objectContaining({ requestId: 'r2' }),
      }),
    ]);
  });

  /*
  Scenario: Enforcing differing response paths and body fields across subscriptions
  Given two response subscriptions filtered by method, path and body field
  When each opens its own exact-filter connection and correlated envelopes arrive
  Then each handler receives only responses matching its own filter
  */
  it('should enforce differing response paths and body fields across subscriptions', () => {
    const { received: firstReceived, handler: firstHandler } = collectEnvelopes();
    const { received: secondReceived, handler: secondHandler } = collectEnvelopes();
    stream.subscribe(
      { types: 'response', methods: 'GET', paths: '/a', bodyFields: { kind: 'x' } },
      firstHandler
    );
    stream.subscribe(
      { types: 'response', methods: 'POST', paths: '/b', bodyFields: { kind: 'y' } },
      secondHandler
    );

    const firstSocket = socketAt(0);
    const secondSocket = socketAt(1);
    expect(firstSocket.url).toContain('types=response.*,request.*&methods=GET');
    expect(firstSocket.url).toContain('paths=%2Fa');
    expect(firstSocket.url).toContain('body.kind=x');
    expect(secondSocket.url).toContain('types=response.*,request.*&methods=POST');
    expect(secondSocket.url).toContain('paths=%2Fb');
    expect(secondSocket.url).toContain('body.kind=y');

    firstSocket.emit('message', {
      data: JSON.stringify({
        type: 'request',
        seq: 1,
        request: {
          action: 'accepted',
          requestId: 'r1',
          method: 'GET',
          path: '/a',
          body: { kind: 'x' },
        },
      }),
    });
    firstSocket.emit('message', {
      data: JSON.stringify({ type: 'response', response: { action: 'sent', requestId: 'r1' } }),
    });
    secondSocket.emit('message', {
      data: JSON.stringify({
        type: 'request',
        seq: 2,
        request: {
          action: 'accepted',
          requestId: 'r2',
          method: 'POST',
          path: '/b',
          body: { kind: 'y' },
        },
      }),
    });
    secondSocket.emit('message', {
      data: JSON.stringify({ type: 'response', response: { action: 'sent', requestId: 'r2' } }),
    });

    expect(firstReceived).toEqual([
      expect.objectContaining({
        type: 'response',
        response: expect.objectContaining({ requestId: 'r1' }),
      }),
    ]);
    expect(secondReceived).toEqual([
      expect.objectContaining({
        type: 'response',
        response: expect.objectContaining({ requestId: 'r2' }),
      }),
    ]);
  });

  /*
  Scenario: Enforcing differing response protocols across subscriptions
  Given two response subscriptions filtered by http and ws protocols
  When each opens its own exact-filter connection and correlated envelopes arrive
  Then each handler receives only the matching protocol
  */
  it('should enforce differing response protocols across subscriptions', () => {
    const { received: httpReceived, handler: httpHandler } = collectEnvelopes();
    const { received: wsReceived, handler: wsHandler } = collectEnvelopes();
    stream.subscribe({ types: 'response', methods: 'GET', protocols: 'http' }, httpHandler);
    stream.subscribe({ types: 'response', methods: 'GET', protocols: 'ws' }, wsHandler);

    const httpSocket = socketAt(0);
    const wsSocket = socketAt(1);
    expect(httpSocket.url).toContain('types=response.*,request.*&methods=GET&protocols=http');
    expect(wsSocket.url).toContain('types=response.*,request.*&methods=GET&protocols=ws');

    httpSocket.emit('message', {
      data: JSON.stringify({
        type: 'request',
        request: { action: 'accepted', requestId: 'r1', method: 'GET', protocol: 'http' },
      }),
    });
    httpSocket.emit('message', {
      data: JSON.stringify({ type: 'response', response: { action: 'sent', requestId: 'r1' } }),
    });
    wsSocket.emit('message', {
      data: JSON.stringify({
        type: 'request',
        request: { action: 'accepted', requestId: 'r2', method: 'GET', protocol: 'ws' },
      }),
    });
    wsSocket.emit('message', {
      data: JSON.stringify({ type: 'response', response: { action: 'sent', requestId: 'r2' } }),
    });

    expect(httpReceived).toEqual([
      expect.objectContaining({
        type: 'response',
        response: expect.objectContaining({ requestId: 'r1' }),
      }),
    ]);
    expect(wsReceived).toEqual([
      expect.objectContaining({
        type: 'response',
        response: expect.objectContaining({ requestId: 'r2' }),
      }),
    ]);
  });

  /*
  Scenario: Preserving request context through example and response ordering
  Given an example and response subscription filtered by GET
  When a request, then example, then response envelope arrive
  Then both the example and response are dispatched using stored request context
  */
  it('should keep request context through example and response ordering', () => {
    const { received, handler } = collectEnvelopes();
    stream.subscribe({ types: ['example', 'response'], methods: 'GET' }, handler);

    const socket = socketAt(0);
    socket.emit('message', {
      data: JSON.stringify({
        type: 'request',
        request: { action: 'accepted', requestId: 'r1', method: 'GET' },
      }),
    });
    socket.emit('message', {
      data: JSON.stringify({
        type: 'example',
        example: { action: 'picked', requestId: 'r1', exampleId: 'ex1' },
      }),
    });
    socket.emit('message', {
      data: JSON.stringify({ type: 'response', response: { action: 'sent', requestId: 'r1' } }),
    });

    expect(received.map(({ type }) => type)).toEqual(['example', 'response']);
  });

  /*
  Scenario: Reporting close diagnostics and reconnecting
  Given a stream with an onStreamError callback
  When the socket closes with an abnormal or normal code and reason
  Then abnormal closes report code and reason, normal closes stay silent, and reconnect proceeds
  */
  it.each<[string, { code: number; reason: string }, RegExp | null]>([
    ['abnormal', { code: 1006, reason: 'abnormal closure' }, /code 1006.*reason: abnormal closure/],
    ['normal', { code: NORMAL_CLOSE_CODE, reason: 'normal' }, null],
  ])('should handle %s closes', (_name, closeEvent, expectedMessage) => {
    vi.useFakeTimers();
    const { stream: errorStream, errors } = createStreamWithHooks();
    errorStream.subscribe({ types: 'request' }, () => {});

    socketAt(0).emit('close', closeEvent);

    if (expectedMessage) {
      expect(errors).toEqual([
        expect.objectContaining({ message: expect.stringMatching(expectedMessage) }),
      ]);
    } else {
      expect(errors).toEqual([]);
    }

    vi.advanceTimersByTime(RECONNECT_BASE_DELAY_MS);
    expect(sockets).toHaveLength(2);
  });

  /*
  Scenario: Reporting WebSocket error events while handlers remain
  Given a stream with an onStreamError callback and an active subscription
  When the socket emits an error event before and after unsubscribe
  Then the callback receives error details only while the handler remains
  */
  it('should report socket error events while handlers remain', () => {
    const { stream: errorStream, errors } = createStreamWithHooks();
    const off = errorStream.subscribe({ types: 'request' }, () => {});

    socketAt(0).emit('error', { message: 'socket failed', code: 1006 });

    expect(errors).toEqual([
      expect.objectContaining({
        message: expect.stringMatching(/socket failed.*code 1006/),
      }),
    ]);

    off();
    socketAt(0).emit('error', { message: 'after unsubscribe' });

    expect(errors).toHaveLength(1);
  });

  /*
  Scenario: Reporting a slow-subscriber close
  Given a stream with an onStreamError callback
  When the server closes the socket with the slow-subscriber close code
  Then the callback receives an error and reconnect waits for the minimum delay
  */
  it('should report slow-subscriber closes', () => {
    vi.useFakeTimers();
    const { stream: errorStream, errors } = createStreamWithHooks();
    errorStream.subscribe({ types: 'request' }, () => {});

    socketAt(0).emit('close', { code: SLOW_SUBSCRIBER_CLOSE_CODE, reason: 'slow subscriber' });

    expect(errors).toEqual([
      expect.objectContaining({ message: expect.stringContaining('slow subscriber') }),
    ]);

    vi.advanceTimersByTime(SLOW_SUBSCRIBER_MIN_RECONNECT_DELAY_MS - 1);
    expect(sockets).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(2);
  });

  /*
  Scenario: Keeping channel filters on their own connection
  Given a channel-filtered request subscription and an unrelated push subscription
  When both subscribe
  Then each connection sends its own exact server filter query
  */
  it('should keep channel filters on their own connection', () => {
    stream.subscribe({ types: 'request', channels: '/a' }, () => {});
    stream.subscribe({ types: 'push' }, () => {});

    expect(sockets).toHaveLength(2);
    expect(socketAt(0).url).toBe(streamUrl('types=request.*&channels=%2Fa'));
    expect(socketAt(1).url).toBe(streamUrl('types=push'));
  });

  /*
  Scenario: Rolling back a subscription when the socket factory throws
  Given a WebSocket factory that throws on the first connection
  When the first subscribe call fails
  Then no ghost subscription remains and a later subscription opens only its own socket
  */
  it('should roll back a subscription when the socket factory throws', () => {
    let attempts = 0;
    const { stream: flakyStream } = createStreamWithHooks({
      wsFactory: (url) => {
        attempts += 1;
        if (attempts === 1) throw new Error('factory boom');
        return createSocket(url);
      },
    });

    const error = captureError<Error>(() => flakyStream.subscribe({ types: 'push' }, () => {}));
    expect(error.message).toBe('factory boom');

    const off = flakyStream.subscribe({ types: 'event' }, () => {});
    expect(sockets).toHaveLength(1);
    expect(socketAt(0).url).toBe(streamUrl('types=event'));

    off();
    expect(socketAt(0).closed).toBe(true);
  });

  /*
  Scenario: Reporting and retrying a failed reconnect attempt
  Given an open subscription and a factory that throws once during reconnect
  When the socket closes unexpectedly
  Then the hook receives the failure and a later retry reconnects
  */
  it('should report and retry a failed reconnect attempt', () => {
    vi.useFakeTimers();
    let attempts = 0;
    const { stream: flakyStream, errors } = createStreamWithHooks({
      wsFactory: (url) => {
        attempts += 1;
        if (attempts === 2) throw new Error('reconnect boom');
        return createSocket(url);
      },
    });
    flakyStream.subscribe({ types: 'request' }, () => {});

    socketAt(0).emit('close', { code: NORMAL_CLOSE_CODE });
    vi.advanceTimersByTime(RECONNECT_BASE_DELAY_MS);

    expect(errors).toEqual([expect.objectContaining({ message: 'reconnect boom' })]);
    expect(sockets).toHaveLength(1);

    vi.advanceTimersByTime(RECONNECT_BASE_DELAY_MS * 2);
    expect(sockets).toHaveLength(2);
  });

  /*
  Scenario: Isolating a throwing subscriber handler
  Given two handlers sharing a filter connection and an onStreamError hook
  When the first handler throws while processing an envelope
  Then the second handler still receives it and the hook reports the error
  */
  it('should isolate subscriber handler errors and report them', () => {
    const { stream: errorStream, errors } = createStreamWithHooks();
    const throwingHandler = () => {
      throw new Error('handler boom');
    };
    const { received: secondReceived, handler: secondHandler } = collectEnvelopes();
    errorStream.subscribe({ types: 'push' }, throwingHandler);
    errorStream.subscribe({ types: 'push' }, secondHandler);

    expect(sockets).toHaveLength(1);
    emitJson(socketAt(0), { type: 'push', push: { channel: 'c' } });

    expect(secondReceived).toEqual([expect.objectContaining({ type: 'push' })]);
    expect(errors).toEqual([expect.objectContaining({ message: 'handler boom' })]);
  });

  /*
  Scenario: Reconnecting despite a throwing onStreamError hook
  Given an onStreamError hook that throws
  When the socket closes unexpectedly
  Then reconnect is still scheduled
  */
  it('should reconnect when the onStreamError hook throws', () => {
    vi.useFakeTimers();
    const { stream: errorStream } = createStreamWithHooks({
      onError: () => {
        throw new Error('hook boom');
      },
    });
    errorStream.subscribe({ types: 'request' }, () => {});

    socketAt(0).emit('close', { code: 1006 });
    vi.advanceTimersByTime(RECONNECT_BASE_DELAY_MS);

    expect(sockets).toHaveLength(2);
  });

  /*
  Scenario: Self-unsubscribing handler during dispatch
  Given two push subscriptions sharing one filter connection
  When the first handler unsubscribes itself as a push envelope arrives
  Then the second handler still receives the envelope and the connection stays open
  */
  it('should keep dispatching when a handler unsubscribes itself', () => {
    const { received: secondReceived, handler: secondHandler } = collectEnvelopes();
    let offFirst: (() => void) | undefined;
    offFirst = stream.subscribe({ types: 'push' }, () => {
      offFirst?.();
    });
    stream.subscribe({ types: 'push' }, secondHandler);

    socketAt(0).emit('message', {
      data: JSON.stringify({ type: 'push', push: { channel: 'c' } }),
    });

    expect(secondReceived).toEqual([expect.objectContaining({ type: 'push' })]);
    expect(socketAt(0).closed).toBe(false);
  });

  /*
  Scenario: Subscribing from a handler during dispatch
  Given a push subscription whose handler adds a second push subscription
  When a push envelope arrives and then a second push envelope arrives
  Then the late subscription skips the in-flight envelope and receives only the next one
  */
  it('should not deliver an in-flight envelope to a handler subscribed during dispatch', () => {
    const { received: lateReceived, handler: lateHandler } = collectEnvelopes();
    stream.subscribe({ types: 'push' }, () => {
      stream.subscribe({ types: 'push' }, lateHandler);
    });

    socketAt(0).emit('message', {
      data: JSON.stringify({ type: 'push', seq: 1, push: { channel: 'c' } }),
    });
    expect(lateReceived).toEqual([]);

    socketAt(0).emit('message', {
      data: JSON.stringify({ type: 'push', seq: 2, push: { channel: 'c' } }),
    });
    expect(lateReceived).toEqual([expect.objectContaining({ type: 'push', seq: 2 })]);
  });

  /*
  Scenario: Replaying the subscribed frame to a handler subscribed during dispatch
  Given a subscribed subscription whose handler synchronously adds a late subscribed handler
  When the subscribed control frame arrives
  Then the original handler receives it once and the late handler receives the stored frame on the microtask
  */
  it('should replay the subscribed frame to a handler subscribed during dispatch', async () => {
    const { received: lateReceived, handler: lateHandler } = collectEnvelopes();
    const { received: readyReceived, handler: collectReady } = collectEnvelopes();
    const readyHandler = (envelope: IManageEnvelope) => {
      collectReady(envelope);
      stream.subscribe({ types: ['subscribed'] }, lateHandler);
    };
    stream.subscribe({ types: ['subscribed'] }, readyHandler);

    const subscribedEnvelope = { type: 'subscribed', ts: 1 };
    socketAt(0).emit('message', { data: JSON.stringify(subscribedEnvelope) });

    expect(readyReceived).toEqual([expect.objectContaining({ type: 'subscribed', ts: 1 })]);
    expect(lateReceived).toEqual([]);
    await Promise.resolve();
    expect(lateReceived).toEqual([subscribedEnvelope]);
  });

  /*
  Scenario: Cancelling a late subscribed replay before the microtask
  Given a ready filter connection that has received its subscribed control frame
  When a matching subscription is added and unsubscribed before the microtask runs
  Then the handler is never invoked
  */
  it('should cancel a pending subscribed replay after unsubscribe', async () => {
    stream.subscribe({ types: ['push', 'subscribed'] }, () => {});
    socketAt(0).emit('message', {
      data: JSON.stringify({ type: 'subscribed', ts: 1 }),
    });

    const { received: lateReceived, handler: lateHandler } = collectEnvelopes();
    const offLate = stream.subscribe({ types: ['push', 'subscribed'] }, lateHandler);
    offLate();
    await Promise.resolve();

    expect(lateReceived).toEqual([]);
  });

  /*
  Scenario: Requiring a fresh subscribed frame after reconnect
  Given a ready filter connection that closes unexpectedly and reconnects
  When a late subscribed subscription is added before the fresh subscribed frame
  Then the stale subscribed frame is not replayed and only the fresh frame is delivered
  */
  it('should require a fresh subscribed frame after reconnect', async () => {
    vi.useFakeTimers();
    const { received: firstReceived, handler: firstHandler } = collectEnvelopes();
    stream.subscribe({ types: ['push', 'subscribed'] }, firstHandler);
    emitJson(socketAt(0), { type: 'subscribed', ts: 1 });
    expect(firstReceived).toHaveLength(1);

    socketAt(0).emit('close', {});
    vi.advanceTimersByTime(RECONNECT_BASE_DELAY_MS);
    expect(sockets).toHaveLength(2);

    const { received: lateReceived, handler: lateHandler } = collectEnvelopes();
    stream.subscribe({ types: ['push', 'subscribed'] }, lateHandler);

    await Promise.resolve();
    expect(lateReceived).toEqual([]);

    socketAt(1).emit('message', {
      data: JSON.stringify({ type: 'subscribed', ts: 2 }),
    });

    expect(lateReceived).toEqual([expect.objectContaining({ type: 'subscribed', ts: 2 })]);
    expect(firstReceived).toHaveLength(2);
  });

  /*
  Scenario: Closing all connections safely when one socket close throws
  Given two active filter connections where the first socket close throws
  When close is called repeatedly
  Then no exception escapes, both sockets are closed, old subscriptions are inactive,
  and a new subscription opens a fresh socket
  */
  it('should close every connection and clear state when a socket close throws', () => {
    const { received: pushReceived, handler: pushHandler } = collectEnvelopes();
    const { received: requestReceived, handler: requestHandler } = collectEnvelopes();
    stream.subscribe({ types: 'push' }, pushHandler);
    stream.subscribe({ types: 'request' }, requestHandler);
    expect(sockets).toHaveLength(2);

    socketAt(0).closeError = new Error('close boom');
    expect(() => stream.close()).not.toThrow();

    expect(socketAt(0).closed).toBe(true);
    expect(socketAt(1).closed).toBe(true);

    socketAt(0).emit('message', {
      data: JSON.stringify({ type: 'push', push: { channel: 'c' } }),
    });
    socketAt(1).emit('message', {
      data: JSON.stringify({
        type: 'request',
        request: { action: 'accepted', requestId: 'r1' },
      }),
    });
    expect(pushReceived).toEqual([]);
    expect(requestReceived).toEqual([]);

    expect(() => stream.close()).not.toThrow();
    stream.subscribe({ types: 'push' }, () => {});
    expect(sockets).toHaveLength(3);
  });

  /*
  Scenario: Routing rejected asynchronous handlers through the error hook
  Given two push subscribers where the first handler returns a rejecting promise
  When a push envelope arrives and then another push arrives
  Then the other subscriber receives both frames and the rejection is reported
  */
  it('should route rejected async handlers through onStreamError and keep delivering', async () => {
    const { stream: errorStream, errors } = createStreamWithHooks();
    const rejectingHandler = async () => {
      throw new Error('async handler boom');
    };
    const { received: otherReceived, handler: otherHandler } = collectEnvelopes();
    errorStream.subscribe({ types: 'push' }, rejectingHandler);
    errorStream.subscribe({ types: 'push' }, otherHandler);

    emitJson(socketAt(0), { type: 'push', seq: 1, push: { channel: 'c' } });
    expect(otherReceived).toHaveLength(1);

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(errors).toEqual([expect.objectContaining({ message: 'async handler boom' })]);

    emitJson(socketAt(0), { type: 'push', seq: 2, push: { channel: 'c' } });
    expect(otherReceived).toHaveLength(2);
  });

  /*
  Scenario: Reconnecting with capped exponential backoff across repeated closes
  Given an active subscription whose socket repeatedly closes unexpectedly
  When reconnect timers advance for each attempt
  Then delays follow the capped exponential schedule from the base delay to the maximum
  */
  it('should reconnect with capped exponential backoff across repeated closes', () => {
    vi.useFakeTimers();
    const { stream: errorStream } = createStreamWithHooks();
    errorStream.subscribe({ types: 'request' }, () => {});

    for (const delay of RECONNECT_BACKOFF_DELAYS) {
      const current = socketAt(sockets.length - 1);
      const before = sockets.length;
      current.emit('close', { code: 1006 });
      vi.advanceTimersByTime(delay - 1);
      expect(sockets).toHaveLength(before);
      vi.advanceTimersByTime(1);
      expect(sockets).toHaveLength(before + 1);
    }
  });

  /*
  Scenario: Resetting reconnect backoff after a successful open or subscribed frame
  Given a connection whose backoff attempt has advanced
  When the reconnected socket emits the given success signal and then closes
  Then the next reconnect uses the base delay again
  */
  it.each([
    'open',
    'subscribed frame',
  ] as const)('should reset reconnect backoff after %s', (signal) => {
    vi.useFakeTimers();
    stream.subscribe({ types: 'request' }, () => {});
    socketAt(0).emit('close', { code: 1006 });
    vi.advanceTimersByTime(RECONNECT_BASE_DELAY_MS);
    expect(sockets).toHaveLength(2);

    if (signal === 'open') {
      socketAt(1).emit('open', {});
    } else {
      emitJson(socketAt(1), { type: 'subscribed', ts: 1 });
    }
    socketAt(1).emit('close', { code: 1006 });

    vi.advanceTimersByTime(RECONNECT_BASE_DELAY_MS - 1);
    expect(sockets).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(3);
  });

  /*
  Scenario: Preserving the slow-subscriber floor after a failed slow-subscriber reconnect
  Given a socket closed with the slow-subscriber code and a reconnect factory that fails once
  When the failed reconnect retry is scheduled
  Then the next retry still waits at least the slow-subscriber minimum delay
  */
  it('should keep the slow-subscriber minimum delay when a slow-subscriber reconnect fails', () => {
    vi.useFakeTimers();
    let attempts = 0;
    const { stream: slowStream, errors } = createStreamWithHooks({
      wsFactory: (url) => {
        attempts += 1;
        if (attempts === 2) throw new Error('reconnect boom');
        return createSocket(url);
      },
    });
    slowStream.subscribe({ types: 'request' }, () => {});

    socketAt(0).emit('close', { code: SLOW_SUBSCRIBER_CLOSE_CODE, reason: 'slow subscriber' });
    vi.advanceTimersByTime(SLOW_SUBSCRIBER_MIN_RECONNECT_DELAY_MS);
    expect(errors.map(({ message }) => message)).toContain('reconnect boom');
    expect(sockets).toHaveLength(1);

    vi.advanceTimersByTime(SLOW_SUBSCRIBER_MIN_RECONNECT_DELAY_MS - 1);
    expect(sockets).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(2);
  });

  /*
  Scenario: Keeping the slow-subscriber floor across later closes
  Given a socket closed with the slow-subscriber code and reconnected without a success signal
  When the next socket closes abnormally
  Then the following reconnect still waits at least the slow-subscriber minimum delay
  */
  it('should keep the slow-subscriber minimum delay across later closes', () => {
    vi.useFakeTimers();
    stream.subscribe({ types: 'request' }, () => {});

    socketAt(0).emit('close', { code: SLOW_SUBSCRIBER_CLOSE_CODE, reason: 'slow subscriber' });
    vi.advanceTimersByTime(SLOW_SUBSCRIBER_MIN_RECONNECT_DELAY_MS);
    expect(sockets).toHaveLength(2);

    socketAt(1).emit('close', { code: 1006 });
    vi.advanceTimersByTime(SLOW_SUBSCRIBER_MIN_RECONNECT_DELAY_MS - 1);
    expect(sockets).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(3);
  });
});

describe('ManagementStream direct construction validation', () => {
  const validWsFactory: TWebSocketFactory = (url) => new FakeSocket(url);

  function constructStream(
    url: unknown,
    wsFactory: unknown,
    onError?: unknown,
    onDebug?: unknown
  ): ManagementStream {
    // @ts-expect-error intentionally invalid runtime constructor inputs
    return new ManagementStream(url, wsFactory, onError, onDebug);
  }

  function expectValidationError(fn: () => unknown): void {
    expect(captureError(fn)).toBeInstanceOf(OASMockValidationError);
  }

  /*
  Scenario: Rejecting invalid management stream URLs at construction
  Given an empty, non-string, relative, or non-ws/wss URL
  When ManagementStream is constructed
  Then it throws OASMockValidationError
  */
  it.each<[string, unknown]>([
    ['empty URL', ''],
    ['whitespace URL', '   '],
    ['null URL', null],
    ['numeric URL', 1],
    ['relative URL', STREAM_PATH],
    ['http URL', `http://${STREAM_HOST}${STREAM_PATH}`],
    ['https URL', `https://${STREAM_HOST}${STREAM_PATH}`],
    ['ftp URL', `ftp://${STREAM_HOST}${STREAM_PATH}`],
    ['unparseable ws URL', 'ws://['],
  ])('should reject %s', (_name, url) => {
    expectValidationError(() => constructStream(url, validWsFactory));
  });

  /*
  Scenario: Rejecting a non-callable wsFactory at construction
  Given a wsFactory that is not callable
  When ManagementStream is constructed
  Then it throws OASMockValidationError
  */
  it.each<[string, unknown]>([
    ['null factory', null],
    ['numeric factory', 1],
    ['string factory', 'factory'],
  ])('should reject %s', (_name, wsFactory) => {
    expectValidationError(() => constructStream(STREAM_URL, wsFactory));
  });

  /*
  Scenario: Rejecting non-callable optional hooks at construction
  Given an onError or onDebug hook that is defined but not callable
  When ManagementStream is constructed
  Then it throws OASMockValidationError
  */
  it.each<[string, unknown, unknown]>([
    ['non-callable onError', 'no', undefined],
    ['non-callable onDebug', undefined, 'no'],
    ['null onError', null, undefined],
    ['null onDebug', undefined, null],
  ])('should reject %s', (_name, onError, onDebug) => {
    expectValidationError(() => constructStream(STREAM_URL, validWsFactory, onError, onDebug));
  });
});
