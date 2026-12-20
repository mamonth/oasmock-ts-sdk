/*
Scenario: Management stream lifecycle and envelope dispatch
Given a ManagementStream with an injected WebSocket factory
When handlers subscribe/unsubscribe and envelopes arrive
Then the socket connects lazily, dispatches to matching handlers, and closes when idle
*/

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OASMockValidationError } from '../errors';
import type { IStreamFilters, WebSocketLike } from '../types';
import { ManagementStream } from './mock-sdk-stream';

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

describe('ManagementStream', () => {
  const sockets = [] as unknown as FakeSocket[] & { 0: FakeSocket; 1: FakeSocket };
  let stream: ManagementStream;

  beforeEach(() => {
    sockets.length = 0;
    stream = new ManagementStream('ws://localhost:19191/_mock/stream', (url) => {
      const socket = new FakeSocket(url);
      sockets.push(socket);
      return socket;
    });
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
    expect(sockets[0]).toBeDefined();
    expect(sockets[0].url).toBe(
      'ws://localhost:19191/_mock/stream?events=user.created&types=event'
    );
  });

  /*
  Scenario: Dispatching matching event envelopes
  Given a subscription to 'user.created'
  When an event envelope with that name arrives
  Then the handler is invoked
  */
  it('should dispatch matching event envelopes', () => {
    const handler = vi.fn();
    stream.onEventName('user.created', handler);

    const socket = sockets[0];
    socket.emit('message', {
      data: JSON.stringify({ type: 'event', ts: 1, event: { name: 'user.created' } }),
    });

    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ type: 'event' }));
  });

  /*
  Scenario: Filtering out non-matching event envelopes
  Given a subscription to 'user.created'
  When another event envelope arrives
  Then the handler is not invoked
  */
  it('should not dispatch non-matching event names', () => {
    const handler = vi.fn();
    stream.onEventName('user.created', handler);

    sockets[0].emit('message', {
      data: JSON.stringify({ type: 'event', event: { name: 'user.other' } }),
    });

    expect(handler).not.toHaveBeenCalled();
  });

  /*
  Scenario: Wildcard event subscription
  Given a subscription to ANY
  When any event envelope arrives
  Then the handler is invoked and the socket has no events filter
  */
  it('should dispatch all events for ANY', () => {
    const handler = vi.fn();
    stream.onEventName('*', handler);

    expect(sockets[0].url).toBe('ws://localhost:19191/_mock/stream?types=event');

    sockets[0].emit('message', {
      data: JSON.stringify({ type: 'event', event: { name: 'anything' } }),
    });

    expect(handler).toHaveBeenCalled();
  });

  /*
  Scenario: Glob matching in event subscription
  Given a subscription to 'user.*'
  When an event with matching prefix arrives
  Then the handler is invoked
  */
  it('should support glob event names', () => {
    const handler = vi.fn();
    stream.onEventName('user.*', handler);

    sockets[0].emit('message', {
      data: JSON.stringify({ type: 'event', event: { name: 'user.created' } }),
    });

    expect(handler).toHaveBeenCalled();
  });

  /*
  Scenario: Dispatching type-based envelopes
  Given a push type subscription
  When a push envelope and an event envelope arrive
  Then only the push handler is invoked
  */
  it('should dispatch type envelope subscriptions', () => {
    const pushHandler = vi.fn();
    stream.onEnvelopeType('push', pushHandler);

    sockets[0].emit('message', {
      data: JSON.stringify({ type: 'push', push: { channel: 'c' } }),
    });
    sockets[0].emit('message', {
      data: JSON.stringify({ type: 'event', event: { name: 'x' } }),
    });

    expect(pushHandler).toHaveBeenCalledTimes(1);
  });

  /*
  Scenario: Closing the socket when the last handler is removed
  Given an active event subscription
  When the unsubscribe function is invoked
  Then the socket is closed
  */
  it('should close when last handler unsubscribes', () => {
    const off = stream.onEventName('user.created', () => {});
    const socket = sockets[0];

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
    const first = sockets[0];

    stream.onEventName('user.updated', () => {});

    expect(sockets).toHaveLength(2);
    expect(first.closed).toBe(false);
    expect(sockets[1].url).toBe(
      'ws://localhost:19191/_mock/stream?events=user.updated&types=event'
    );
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
    const first = sockets[0];

    first.emit('close', {});

    expect(sockets).toHaveLength(1);

    vi.advanceTimersByTime(500);

    expect(sockets).toHaveLength(2);
    expect(sockets[1].url).toContain('events=user.created');
  });

  /*
  Scenario: Reporting invalid JSON frames through the debug hook without dropping dispatch
  Given an active push subscription with onStreamError and onStreamDebug hooks
  When a non-JSON message arrives and then a valid push arrives
  Then the debug hook receives an invalid-json record, the error hook is not called,
  the socket stays open, and the valid push is dispatched
  */
  it('should report invalid JSON messages through the debug hook and keep dispatching', () => {
    const onError = vi.fn();
    const onDebug = vi.fn();
    const debugStream = new ManagementStream(
      'ws://localhost:19191/_mock/stream',
      (url) => {
        const socket = new FakeSocket(url);
        sockets.push(socket);
        return socket;
      },
      onError,
      onDebug
    );
    const handler = vi.fn();
    debugStream.subscribe({ types: 'push' }, handler);

    const socket = sockets[0];
    expect(() => socket.emit('message', { data: 'not-json' })).not.toThrow();

    expect(handler).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    expect(onDebug).toHaveBeenCalledTimes(1);
    const record = onDebug.mock.calls[0]?.[0];
    expect(record).toEqual(
      expect.objectContaining({
        event: 'inbound-frame-ignored',
        reason: 'invalid-json',
        message: expect.any(String),
        data: 'not-json',
        error: expect.any(Error),
      })
    );
    expect(socket.closed).toBe(false);

    socket.emit('message', {
      data: JSON.stringify({ type: 'push', push: { channel: 'c' } }),
    });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  /*
  Scenario: Reporting non-string frame data through the debug hook
  Given an active push subscription with onStreamError and onStreamDebug hooks
  When a frame event with non-string data arrives
  Then the debug hook receives an unsupported-data record and the error hook is not called
  */
  it('should report non-string frame data through the debug hook', () => {
    const onError = vi.fn();
    const onDebug = vi.fn();
    const debugStream = new ManagementStream(
      'ws://localhost:19191/_mock/stream',
      (url) => {
        const socket = new FakeSocket(url);
        sockets.push(socket);
        return socket;
      },
      onError,
      onDebug
    );
    const handler = vi.fn();
    debugStream.subscribe({ types: 'push' }, handler);

    const socket = sockets[0];
    const data = { type: 'push', push: { channel: 'c' } };
    expect(() => socket.emit('message', { data })).not.toThrow();

    expect(handler).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    expect(onDebug).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'inbound-frame-ignored',
        reason: 'unsupported-data',
        message: expect.any(String),
        data,
      })
    );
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
    const onError = vi.fn();
    const onDebug = vi.fn();
    const debugStream = new ManagementStream(
      'ws://localhost:19191/_mock/stream',
      (url) => {
        const socket = new FakeSocket(url);
        sockets.push(socket);
        return socket;
      },
      onError,
      onDebug
    );
    const handler = vi.fn();
    debugStream.subscribe({ types: 'push' }, handler);

    const socket = sockets[0];
    expect(() => socket.emit('message', { data: payload })).not.toThrow();
    expect(handler).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    expect(onDebug).toHaveBeenCalledTimes(1);
    const record = onDebug.mock.calls[0]?.[0];
    expect(record).toEqual(
      expect.objectContaining({
        event: 'inbound-frame-ignored',
        reason: 'invalid-envelope',
        message: expect.any(String),
        data: JSON.parse(payload),
      })
    );
    expect(socket.closed).toBe(false);

    socket.emit('message', {
      data: JSON.stringify({ type: 'push', push: { channel: 'c' } }),
    });

    expect(handler).toHaveBeenCalledTimes(1);
  });

  /*
  Scenario: Reporting repeated malformed frames through the debug hook
  Given an active push subscription with onStreamError and onStreamDebug hooks
  When invalid JSON, invalid envelope, and non-string data frames arrive in sequence
  Then each ignored frame emits its own debug record and the error hook is not called
  */
  it('should report repeated malformed frames through the debug hook', () => {
    const onError = vi.fn();
    const onDebug = vi.fn();
    const debugStream = new ManagementStream(
      'ws://localhost:19191/_mock/stream',
      (url) => {
        const socket = new FakeSocket(url);
        sockets.push(socket);
        return socket;
      },
      onError,
      onDebug
    );
    debugStream.subscribe({ types: 'push' }, vi.fn());

    const socket = sockets[0];
    socket.emit('message', { data: 'still-not-json' });
    socket.emit('message', { data: JSON.stringify({ type: 'response' }) });
    socket.emit('message', { data: 42 });

    expect(onError).not.toHaveBeenCalled();
    expect(onDebug).toHaveBeenCalledTimes(3);
    expect(onDebug.mock.calls.map(([record]) => record.reason)).toEqual([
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
    const onError = vi.fn();
    const onDebug = vi.fn(() => {
      throw new Error('debug boom');
    });
    const debugStream = new ManagementStream(
      'ws://localhost:19191/_mock/stream',
      (url) => {
        const socket = new FakeSocket(url);
        sockets.push(socket);
        return socket;
      },
      onError,
      onDebug
    );
    const handler = vi.fn();
    debugStream.subscribe({ types: 'push' }, handler);

    const socket = sockets[0];
    expect(() => socket.emit('message', { data: 'not-json' })).not.toThrow();
    expect(onDebug).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();

    socket.emit('message', {
      data: JSON.stringify({ type: 'push', push: { channel: 'c' } }),
    });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  /*
  Scenario: Dispatching the subscribed control frame
  Given a subscription to subscribed
  When the server sends the subscribed control frame
  Then only the subscribed handler is invoked
  */
  it('should dispatch subscribed control frames', () => {
    const readyHandler = vi.fn();
    const domainHandler = vi.fn();
    stream.subscribe({ types: ['subscribed'] }, readyHandler);
    stream.subscribe({ types: ['request'] }, domainHandler);

    sockets[0].emit('message', {
      data: JSON.stringify({ type: 'subscribed', ts: 1 }),
    });
    sockets[1].emit('message', {
      data: JSON.stringify({ type: 'subscribed', ts: 1 }),
    });

    expect(readyHandler).toHaveBeenCalledTimes(1);
    expect(domainHandler).not.toHaveBeenCalled();
  });

  /*
  Scenario: Dispatching subscribed control frames to wildcard type filters
  Given subscriptions using '*' and ['*'] type wildcards
  When the server sends the subscribed control frame
  Then both wildcard handlers receive it
  */
  it('should dispatch subscribed control frames to wildcard type filters', () => {
    const scalarWildcardHandler = vi.fn();
    const arrayWildcardHandler = vi.fn();
    stream.subscribe({ types: '*' }, scalarWildcardHandler);
    stream.subscribe({ types: ['*'] }, arrayWildcardHandler);

    sockets[0].emit('message', {
      data: JSON.stringify({ type: 'subscribed', ts: 1 }),
    });

    expect(scalarWildcardHandler).toHaveBeenCalledTimes(1);
    expect(arrayWildcardHandler).toHaveBeenCalledTimes(1);
  });

  /*
  Scenario: Dispatching subscribed control frames when subscribed is combined with another type
  Given a subscription whose type filter includes subscribed and request
  When the subscribed control frame and a request envelope arrive
  Then the handler receives both frames
  */
  it('should dispatch subscribed control frames when combined with domain types', () => {
    const handler = vi.fn();
    stream.subscribe({ types: ['subscribed', 'request'] }, handler);

    sockets[0].emit('message', {
      data: JSON.stringify({ type: 'subscribed', ts: 1 }),
    });
    sockets[0].emit('message', {
      data: JSON.stringify({
        type: 'request',
        request: { action: 'accepted', requestId: 'r1', method: 'GET' },
      }),
    });

    expect(handler).toHaveBeenCalledTimes(2);
  });

  /*
  Scenario: Not dispatching subscribed control frames when types are omitted
  Given a subscription filter without a types field
  When the server sends the subscribed control frame
  Then the handler is not invoked
  */
  it('should not dispatch subscribed control frames when types are omitted', () => {
    const handler = vi.fn();
    stream.subscribe({ methods: 'GET' }, handler);

    sockets[0].emit('message', {
      data: JSON.stringify({ type: 'subscribed', ts: 1 }),
    });

    expect(handler).not.toHaveBeenCalled();
  });

  /*
  Scenario: Replaying the stored subscribed frame to a late wildcard subscriber
  Given a wildcard connection that has received its subscribed control frame
  When another wildcard subscription is added later
  Then the late handler receives the stored subscribed frame on the microtask
  */
  it('should replay the stored subscribed frame to a late wildcard subscriber', async () => {
    stream.subscribe({ types: '*' }, () => {});
    const subscribedEnvelope = { type: 'subscribed', ts: 1 };
    sockets[0].emit('message', { data: JSON.stringify(subscribedEnvelope) });

    const lateHandler = vi.fn();
    stream.subscribe({ types: ['*'] }, lateHandler);

    expect(lateHandler).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(lateHandler).toHaveBeenCalledTimes(1);
    expect(lateHandler).toHaveBeenCalledWith(subscribedEnvelope);
  });

  /*
  Scenario: Rejecting invalid or malformed stream filters before connecting
  Given a ManagementStream and invalid runtime filter inputs
  When subscribe is called
  Then OASMockValidationError is thrown and no socket is opened
  */
  it.each([
    ['null', null],
    ['non-object', 'push'],
    ['non-string type entry', { types: [1] }],
    ['invalid field-map value', { bodyFields: { kind: 1 } }],
    ['non-integer response code', { responseCodes: [200.5] }],
    ['unknown protocol', { protocols: ['ftp'] }],
    ['unknown filter key', { type: 'request' }],
    ['unknown filter key with undefined value', { foo: undefined }],
  ])('should reject %s filters before connecting', (_name, filters) => {
    const subscribe = () => stream.subscribe(filters as unknown as IStreamFilters, vi.fn());

    expect(subscribe).toThrow(OASMockValidationError);
    expect(sockets).toHaveLength(0);
  });

  /*
  Scenario: Filtering request and response envelopes by methods and protocols
  Given a filter object for request/response envelopes
  When matching and non-matching envelopes arrive
  Then only matching envelopes are dispatched
  */
  it('should filter request and response envelopes by method and protocol', () => {
    const handler = vi.fn();
    stream.subscribe(
      { types: ['request', 'response'], methods: 'POST', protocols: 'http' },
      handler
    );

    sockets[0].emit('message', {
      data: JSON.stringify({
        type: 'request',
        seq: 1,
        request: { action: 'accepted', requestId: 'r1', method: 'POST', protocol: 'http' },
      }),
    });
    sockets[0].emit('message', {
      data: JSON.stringify({
        type: 'response',
        seq: 2,
        response: { action: 'sent', requestId: 'r1', statusCode: 201 },
      }),
    });
    sockets[0].emit('message', {
      data: JSON.stringify({
        type: 'request',
        seq: 3,
        request: { action: 'accepted', requestId: 'r2', method: 'GET', protocol: 'http' },
      }),
    });

    expect(handler).toHaveBeenCalledTimes(2);
    expect(handler.mock.calls[0]?.[0].type).toBe('request');
    expect(handler.mock.calls[1]?.[0].type).toBe('response');
  });

  /*
  Scenario: Filtering channel-bearing envelopes by channel globs
  Given a channel glob filter
  When push envelopes on matching and non-matching channels arrive
  Then only the matching channel is dispatched
  */
  it('should filter channel-bearing envelopes by channel glob', () => {
    const handler = vi.fn();
    stream.subscribe({ types: 'push', channels: '/schema/*' }, handler);

    sockets[0].emit('message', {
      data: JSON.stringify({ type: 'push', seq: 1, push: { channel: '/schema/a' } }),
    });
    sockets[0].emit('message', {
      data: JSON.stringify({ type: 'push', seq: 2, push: { channel: '/other/a' } }),
    });

    expect(handler).toHaveBeenCalledTimes(1);
  });

  /*
  Scenario: Enforcing differing response methods across subscriptions
  Given two response subscriptions filtered by GET and POST
  When each opens its own exact-filter connection and correlated envelopes arrive
  Then each handler sees only its method's response
  */
  it('should enforce differing response methods across subscriptions', () => {
    const getHandler = vi.fn();
    const postHandler = vi.fn();
    stream.subscribe({ types: 'response', methods: 'GET' }, getHandler);
    stream.subscribe({ types: 'response', methods: 'POST' }, postHandler);

    const getSocket = sockets[0];
    const postSocket = sockets[1];
    expect(getSocket.url).toBe(
      'ws://localhost:19191/_mock/stream?types=response.*,request.*&methods=GET'
    );
    expect(postSocket.url).toBe(
      'ws://localhost:19191/_mock/stream?types=response.*,request.*&methods=POST'
    );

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

    expect(getHandler).toHaveBeenCalledTimes(1);
    expect(getHandler.mock.calls[0]?.[0].response.requestId).toBe('r1');
    expect(postHandler).toHaveBeenCalledTimes(1);
    expect(postHandler.mock.calls[0]?.[0].response.requestId).toBe('r2');
  });

  /*
  Scenario: Enforcing differing response paths and body fields across subscriptions
  Given two response subscriptions filtered by method, path and body field
  When each opens its own exact-filter connection and correlated envelopes arrive
  Then each handler receives only responses matching its own filter
  */
  it('should enforce differing response paths and body fields across subscriptions', () => {
    const firstHandler = vi.fn();
    const secondHandler = vi.fn();
    stream.subscribe(
      { types: 'response', methods: 'GET', paths: '/a', bodyFields: { kind: 'x' } },
      firstHandler
    );
    stream.subscribe(
      { types: 'response', methods: 'POST', paths: '/b', bodyFields: { kind: 'y' } },
      secondHandler
    );

    const firstSocket = sockets[0];
    const secondSocket = sockets[1];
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

    expect(firstHandler).toHaveBeenCalledTimes(1);
    expect(firstHandler.mock.calls[0]?.[0].response.requestId).toBe('r1');
    expect(secondHandler).toHaveBeenCalledTimes(1);
    expect(secondHandler.mock.calls[0]?.[0].response.requestId).toBe('r2');
  });

  /*
  Scenario: Enforcing differing response protocols across subscriptions
  Given two response subscriptions filtered by http and ws protocols
  When each opens its own exact-filter connection and correlated envelopes arrive
  Then each handler receives only the matching protocol
  */
  it('should enforce differing response protocols across subscriptions', () => {
    const httpHandler = vi.fn();
    const wsHandler = vi.fn();
    stream.subscribe({ types: 'response', methods: 'GET', protocols: 'http' }, httpHandler);
    stream.subscribe({ types: 'response', methods: 'GET', protocols: 'ws' }, wsHandler);

    const httpSocket = sockets[0];
    const wsSocket = sockets[1];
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

    expect(httpHandler).toHaveBeenCalledTimes(1);
    expect(httpHandler.mock.calls[0]?.[0].response.requestId).toBe('r1');
    expect(wsHandler).toHaveBeenCalledTimes(1);
    expect(wsHandler.mock.calls[0]?.[0].response.requestId).toBe('r2');
  });

  /*
  Scenario: Preserving request context through example and response ordering
  Given an example and response subscription filtered by GET
  When a request, then example, then response envelope arrive
  Then both the example and response are dispatched using stored request context
  */
  it('should keep request context through example and response ordering', () => {
    const handler = vi.fn();
    stream.subscribe({ types: ['example', 'response'], methods: 'GET' }, handler);

    const socket = sockets[0];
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

    expect(handler).toHaveBeenCalledTimes(2);
    expect(handler.mock.calls[0]?.[0].type).toBe('example');
    expect(handler.mock.calls[1]?.[0].type).toBe('response');
  });

  /*
  Scenario: Reporting an abnormal close
  Given a stream with an onStreamError callback
  When the socket closes with an abnormal code and reason
  Then the callback receives code and reason details and reconnect proceeds
  */
  it('should report abnormal closes with code and reason', () => {
    vi.useFakeTimers();
    const onError = vi.fn();
    const errorStream = new ManagementStream(
      'ws://localhost:19191/_mock/stream',
      (url) => {
        const socket = new FakeSocket(url);
        sockets.push(socket);
        return socket;
      },
      onError
    );
    errorStream.subscribe({ types: 'request' }, () => {});

    sockets[0].emit('close', { code: 1006, reason: 'abnormal closure' });

    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringMatching(/code 1006.*reason: abnormal closure/),
      })
    );

    vi.advanceTimersByTime(500);
    expect(sockets).toHaveLength(2);
  });

  /*
  Scenario: Ignoring normal closes in the error hook
  Given a stream with an onStreamError callback
  When the socket closes with code 1000
  Then the callback is not invoked and reconnect still proceeds
  */
  it('should not report normal close code 1000', () => {
    vi.useFakeTimers();
    const onError = vi.fn();
    const errorStream = new ManagementStream(
      'ws://localhost:19191/_mock/stream',
      (url) => {
        const socket = new FakeSocket(url);
        sockets.push(socket);
        return socket;
      },
      onError
    );
    errorStream.subscribe({ types: 'request' }, () => {});

    sockets[0].emit('close', { code: 1000, reason: 'normal' });

    expect(onError).not.toHaveBeenCalled();

    vi.advanceTimersByTime(500);
    expect(sockets).toHaveLength(2);
  });

  /*
  Scenario: Reporting WebSocket error events while handlers remain
  Given a stream with an onStreamError callback and an active subscription
  When the socket emits an error event before and after unsubscribe
  Then the callback receives error details only while the handler remains
  */
  it('should report socket error events while handlers remain', () => {
    const onError = vi.fn();
    const errorStream = new ManagementStream(
      'ws://localhost:19191/_mock/stream',
      (url) => {
        const socket = new FakeSocket(url);
        sockets.push(socket);
        return socket;
      },
      onError
    );
    const off = errorStream.subscribe({ types: 'request' }, () => {});

    sockets[0].emit('error', { message: 'socket failed', code: 1006 });

    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringMatching(/socket failed.*code 1006/),
      })
    );

    off();
    sockets[0].emit('error', { message: 'after unsubscribe' });

    expect(onError).toHaveBeenCalledTimes(1);
  });

  /*
  Scenario: Reporting a slow-subscriber close
  Given a stream with an onStreamError callback
  When the server closes the socket with code 1013
  Then the callback receives an error and reconnect is delayed
  */
  it('should report 1013 slow-subscriber closes', () => {
    vi.useFakeTimers();
    const onError = vi.fn();
    const errorStream = new ManagementStream(
      'ws://localhost:19191/_mock/stream',
      (url) => {
        const socket = new FakeSocket(url);
        sockets.push(socket);
        return socket;
      },
      onError
    );
    errorStream.subscribe({ types: 'request' }, () => {});

    sockets[0].emit('close', { code: 1013, reason: 'slow subscriber' });

    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining('slow subscriber') })
    );

    vi.advanceTimersByTime(1000);
    expect(sockets).toHaveLength(1);
    vi.advanceTimersByTime(4000);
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
    expect(sockets[0].url).toBe('ws://localhost:19191/_mock/stream?types=request.*&channels=%2Fa');
    expect(sockets[1].url).toBe('ws://localhost:19191/_mock/stream?types=push');
  });

  /*
  Scenario: Rolling back a subscription when the socket factory throws
  Given a WebSocket factory that throws on the first connection
  When the first subscribe call fails
  Then no ghost subscription remains and a later subscription opens only its own socket
  */
  it('should roll back a subscription when the socket factory throws', () => {
    let attempts = 0;
    const flakyStream = new ManagementStream('ws://localhost:19191/_mock/stream', (url) => {
      attempts += 1;
      if (attempts === 1) throw new Error('factory boom');
      const socket = new FakeSocket(url);
      sockets.push(socket);
      return socket;
    });

    expect(() => flakyStream.subscribe({ types: 'push' }, () => {})).toThrow('factory boom');

    const off = flakyStream.subscribe({ types: 'event' }, () => {});
    expect(sockets).toHaveLength(1);
    expect(sockets[0].url).toBe('ws://localhost:19191/_mock/stream?types=event');

    off();
    expect(sockets[0].closed).toBe(true);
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
    const onError = vi.fn();
    const flakyStream = new ManagementStream(
      'ws://localhost:19191/_mock/stream',
      (url) => {
        attempts += 1;
        if (attempts === 2) throw new Error('reconnect boom');
        const socket = new FakeSocket(url);
        sockets.push(socket);
        return socket;
      },
      onError
    );
    flakyStream.subscribe({ types: 'request' }, () => {});

    sockets[0].emit('close', { code: 1000 });
    vi.advanceTimersByTime(500);

    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'reconnect boom' }));
    expect(sockets).toHaveLength(1);

    vi.advanceTimersByTime(1000);
    expect(sockets).toHaveLength(2);
  });

  /*
  Scenario: Isolating a throwing subscriber handler
  Given two handlers sharing a filter connection and an onStreamError hook
  When the first handler throws while processing an envelope
  Then the second handler still receives it and the hook reports the error
  */
  it('should isolate subscriber handler errors and report them', () => {
    const onError = vi.fn();
    const errorStream = new ManagementStream(
      'ws://localhost:19191/_mock/stream',
      (url) => {
        const socket = new FakeSocket(url);
        sockets.push(socket);
        return socket;
      },
      onError
    );
    const throwingHandler = vi.fn(() => {
      throw new Error('handler boom');
    });
    const secondHandler = vi.fn();
    errorStream.subscribe({ types: 'push' }, throwingHandler);
    errorStream.subscribe({ types: 'push' }, secondHandler);

    expect(sockets).toHaveLength(1);
    sockets[0].emit('message', {
      data: JSON.stringify({ type: 'push', push: { channel: 'c' } }),
    });

    expect(secondHandler).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'handler boom' }));
  });

  /*
  Scenario: Reconnecting despite a throwing onStreamError hook
  Given an onStreamError hook that throws
  When the socket closes unexpectedly
  Then reconnect is still scheduled
  */
  it('should reconnect when the onStreamError hook throws', () => {
    vi.useFakeTimers();
    const onError = vi.fn(() => {
      throw new Error('hook boom');
    });
    const errorStream = new ManagementStream(
      'ws://localhost:19191/_mock/stream',
      (url) => {
        const socket = new FakeSocket(url);
        sockets.push(socket);
        return socket;
      },
      onError
    );
    errorStream.subscribe({ types: 'request' }, () => {});

    sockets[0].emit('close', { code: 1006 });
    vi.advanceTimersByTime(500);

    expect(sockets).toHaveLength(2);
  });

  /*
  Scenario: Self-unsubscribing handler during dispatch
  Given two push subscriptions sharing one filter connection
  When the first handler unsubscribes itself as a push envelope arrives
  Then the second handler still receives the envelope and the connection stays open
  */
  it('should keep dispatching when a handler unsubscribes itself', () => {
    const secondHandler = vi.fn();
    let offFirst: (() => void) | undefined;
    offFirst = stream.subscribe({ types: 'push' }, () => {
      offFirst?.();
    });
    stream.subscribe({ types: 'push' }, secondHandler);

    sockets[0].emit('message', {
      data: JSON.stringify({ type: 'push', push: { channel: 'c' } }),
    });

    expect(secondHandler).toHaveBeenCalledTimes(1);
    expect(sockets[0].closed).toBe(false);
  });

  /*
  Scenario: Subscribing from a handler during dispatch
  Given a push subscription whose handler adds a second push subscription
  When a push envelope arrives and then a second push envelope arrives
  Then the late subscription skips the in-flight envelope and receives only the next one
  */
  it('should not deliver an in-flight envelope to a handler subscribed during dispatch', () => {
    const lateHandler = vi.fn();
    stream.subscribe({ types: 'push' }, () => {
      stream.subscribe({ types: 'push' }, lateHandler);
    });

    sockets[0].emit('message', {
      data: JSON.stringify({ type: 'push', seq: 1, push: { channel: 'c' } }),
    });
    expect(lateHandler).not.toHaveBeenCalled();

    sockets[0].emit('message', {
      data: JSON.stringify({ type: 'push', seq: 2, push: { channel: 'c' } }),
    });
    expect(lateHandler).toHaveBeenCalledTimes(1);
  });

  /*
  Scenario: Replaying the subscribed frame to a handler subscribed during dispatch
  Given a subscribed subscription whose handler synchronously adds a late subscribed handler
  When the subscribed control frame arrives
  Then the original handler receives it once and the late handler receives the stored frame on the microtask
  */
  it('should replay the subscribed frame to a handler subscribed during dispatch', async () => {
    const lateHandler = vi.fn();
    const readyHandler = vi.fn(() => {
      stream.subscribe({ types: ['subscribed'] }, lateHandler);
    });
    stream.subscribe({ types: ['subscribed'] }, readyHandler);

    const subscribedEnvelope = { type: 'subscribed', ts: 1 };
    sockets[0].emit('message', { data: JSON.stringify(subscribedEnvelope) });

    expect(readyHandler).toHaveBeenCalledTimes(1);
    expect(lateHandler).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(lateHandler).toHaveBeenCalledTimes(1);
    expect(lateHandler).toHaveBeenCalledWith(subscribedEnvelope);
  });

  /*
  Scenario: Replaying the stored subscribed frame to a late subscriber
  Given a ready filter connection that has received its subscribed control frame
  When a matching subscription including subscribed is added later
  Then the handler receives the stored subscribed frame on the microtask
  */
  it('should replay the stored subscribed frame to a late subscriber', async () => {
    stream.subscribe({ types: ['push', 'subscribed'] }, () => {});
    const subscribedEnvelope = { type: 'subscribed', ts: 1 };
    sockets[0].emit('message', { data: JSON.stringify(subscribedEnvelope) });

    const lateHandler = vi.fn();
    stream.subscribe({ types: ['push', 'subscribed'] }, lateHandler);

    expect(lateHandler).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(lateHandler).toHaveBeenCalledTimes(1);
    expect(lateHandler).toHaveBeenCalledWith(subscribedEnvelope);
  });

  /*
  Scenario: Cancelling a late subscribed replay before the microtask
  Given a ready filter connection that has received its subscribed control frame
  When a matching subscription is added and unsubscribed before the microtask runs
  Then the handler is never invoked
  */
  it('should cancel a pending subscribed replay after unsubscribe', async () => {
    stream.subscribe({ types: ['push', 'subscribed'] }, () => {});
    sockets[0].emit('message', {
      data: JSON.stringify({ type: 'subscribed', ts: 1 }),
    });

    const lateHandler = vi.fn();
    const offLate = stream.subscribe({ types: ['push', 'subscribed'] }, lateHandler);
    offLate();
    await Promise.resolve();

    expect(lateHandler).not.toHaveBeenCalled();
  });

  /*
  Scenario: Requiring a fresh subscribed frame after reconnect
  Given a ready filter connection that closes unexpectedly and reconnects
  When a late subscribed subscription is added before the fresh subscribed frame
  Then the stale subscribed frame is not replayed and only the fresh frame is delivered
  */
  it('should require a fresh subscribed frame after reconnect', async () => {
    vi.useFakeTimers();
    const firstHandler = vi.fn();
    stream.subscribe({ types: ['push', 'subscribed'] }, firstHandler);
    sockets[0].emit('message', {
      data: JSON.stringify({ type: 'subscribed', ts: 1 }),
    });
    expect(firstHandler).toHaveBeenCalledTimes(1);

    sockets[0].emit('close', {});
    vi.advanceTimersByTime(500);
    expect(sockets).toHaveLength(2);

    const lateHandler = vi.fn();
    stream.subscribe({ types: ['push', 'subscribed'] }, lateHandler);

    await Promise.resolve();
    expect(lateHandler).not.toHaveBeenCalled();

    sockets[1].emit('message', {
      data: JSON.stringify({ type: 'subscribed', ts: 2 }),
    });

    expect(lateHandler).toHaveBeenCalledTimes(1);
    expect(lateHandler).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'subscribed', ts: 2 })
    );
    expect(firstHandler).toHaveBeenCalledTimes(2);
  });

  /*
  Scenario: Closing all connections safely when one socket close throws
  Given two active filter connections where the first socket close throws
  When close is called repeatedly
  Then no exception escapes, both sockets are closed, old subscriptions are inactive,
  and a new subscription opens a fresh socket
  */
  it('should close every connection and clear state when a socket close throws', () => {
    const pushHandler = vi.fn();
    const requestHandler = vi.fn();
    stream.subscribe({ types: 'push' }, pushHandler);
    stream.subscribe({ types: 'request' }, requestHandler);
    expect(sockets).toHaveLength(2);

    sockets[0].closeError = new Error('close boom');
    expect(() => stream.close()).not.toThrow();

    expect(sockets[0].closed).toBe(true);
    expect(sockets[1].closed).toBe(true);

    sockets[0].emit('message', {
      data: JSON.stringify({ type: 'push', push: { channel: 'c' } }),
    });
    sockets[1].emit('message', {
      data: JSON.stringify({
        type: 'request',
        request: { action: 'accepted', requestId: 'r1' },
      }),
    });
    expect(pushHandler).not.toHaveBeenCalled();
    expect(requestHandler).not.toHaveBeenCalled();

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
    const onError = vi.fn();
    const errorStream = new ManagementStream(
      'ws://localhost:19191/_mock/stream',
      (url) => {
        const socket = new FakeSocket(url);
        sockets.push(socket);
        return socket;
      },
      onError
    );
    const rejectingHandler = vi.fn(async () => {
      throw new Error('async handler boom');
    });
    const otherHandler = vi.fn();
    errorStream.subscribe({ types: 'push' }, rejectingHandler);
    errorStream.subscribe({ types: 'push' }, otherHandler);

    sockets[0].emit('message', {
      data: JSON.stringify({ type: 'push', seq: 1, push: { channel: 'c' } }),
    });
    expect(otherHandler).toHaveBeenCalledTimes(1);

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'async handler boom' })
    );

    sockets[0].emit('message', {
      data: JSON.stringify({ type: 'push', seq: 2, push: { channel: 'c' } }),
    });
    expect(otherHandler).toHaveBeenCalledTimes(2);
  });

  /*
  Scenario: Reconnecting with capped exponential backoff across repeated closes
  Given an active subscription whose socket repeatedly closes unexpectedly
  When reconnect timers advance for each attempt
  Then delays follow 500ms, 1000ms, 2000ms, 4000ms, 8000ms, 16000ms, and cap at 30000ms
  */
  it('should reconnect with capped exponential backoff across repeated closes', () => {
    vi.useFakeTimers();
    const onError = vi.fn();
    const errorStream = new ManagementStream(
      'ws://localhost:19191/_mock/stream',
      (url) => {
        const socket = new FakeSocket(url);
        sockets.push(socket);
        return socket;
      },
      onError
    );
    errorStream.subscribe({ types: 'request' }, () => {});
    const delays = [500, 1000, 2000, 4000, 8000, 16000, 30000, 30000];

    for (const delay of delays) {
      const current = sockets[sockets.length - 1];
      if (!current) throw new Error('expected an open socket');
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
  Then the next reconnect uses the base 500ms delay again
  */
  it.each([
    'open',
    'subscribed frame',
  ] as const)('should reset reconnect backoff after %s', (signal) => {
    vi.useFakeTimers();
    stream.subscribe({ types: 'request' }, () => {});
    sockets[0].emit('close', { code: 1006 });
    vi.advanceTimersByTime(500);
    expect(sockets).toHaveLength(2);

    if (signal === 'open') {
      sockets[1].emit('open', {});
    } else {
      sockets[1].emit('message', {
        data: JSON.stringify({ type: 'subscribed', ts: 1 }),
      });
    }
    sockets[1].emit('close', { code: 1006 });

    vi.advanceTimersByTime(499);
    expect(sockets).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(3);
  });

  /*
  Scenario: Preserving the slow-subscriber floor after a failed 1013 reconnect
  Given a socket closed with code 1013 and a reconnect factory that fails once
  When the failed reconnect retry is scheduled
  Then the next retry still waits at least 5000ms
  */
  it('should keep the slow-subscriber minimum delay when a 1013 reconnect fails', () => {
    vi.useFakeTimers();
    let attempts = 0;
    const onError = vi.fn();
    const slowStream = new ManagementStream(
      'ws://localhost:19191/_mock/stream',
      (url) => {
        attempts += 1;
        if (attempts === 2) throw new Error('reconnect boom');
        const socket = new FakeSocket(url);
        sockets.push(socket);
        return socket;
      },
      onError
    );
    slowStream.subscribe({ types: 'request' }, () => {});

    sockets[0].emit('close', { code: 1013, reason: 'slow subscriber' });
    vi.advanceTimersByTime(5000);
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'reconnect boom' }));
    expect(sockets).toHaveLength(1);

    vi.advanceTimersByTime(4999);
    expect(sockets).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(2);
  });

  /*
  Scenario: Keeping the slow-subscriber floor across later closes
  Given a socket closed with code 1013 and reconnected without a success signal
  When the next socket closes abnormally
  Then the following reconnect still waits at least 5000ms
  */
  it('should keep the slow-subscriber minimum delay across later closes', () => {
    vi.useFakeTimers();
    stream.subscribe({ types: 'request' }, () => {});

    sockets[0].emit('close', { code: 1013, reason: 'slow subscriber' });
    vi.advanceTimersByTime(5000);
    expect(sockets).toHaveLength(2);

    sockets[1].emit('close', { code: 1006 });
    vi.advanceTimersByTime(4999);
    expect(sockets).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(3);
  });
});

describe('ManagementStream direct construction validation', () => {
  const validWsFactory = (url: string) => new FakeSocket(url);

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
    ['relative URL', '/_mock/stream'],
    ['http URL', 'http://localhost:19191/_mock/stream'],
    ['https URL', 'https://localhost:19191/_mock/stream'],
    ['ftp URL', 'ftp://localhost:19191/_mock/stream'],
    ['unparseable ws URL', 'ws://['],
  ])('should reject %s', (_name, url) => {
    expect(() => new ManagementStream(url as string, validWsFactory)).toThrow(
      OASMockValidationError
    );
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
    expect(
      () => new ManagementStream('ws://localhost:19191/_mock/stream', wsFactory as never)
    ).toThrow(OASMockValidationError);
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
    expect(
      () =>
        new ManagementStream(
          'ws://localhost:19191/_mock/stream',
          validWsFactory,
          onError as ((error: Error) => void) | undefined,
          onDebug as never
        )
    ).toThrow(OASMockValidationError);
  });
});
