/*
Scenario: SDK integration with running OASMock server
Given a running OASMock server
When SDK is used to mock responses
Then mocked responses are returned for matching requests
And request history can be retrieved

Related spec scenarios: RS.SDK.1, RS.SDK.2, RS.SDK.3
*/

import {
  type IStreamDebugRecord,
  MockSDK,
  OASMockValidationError,
  type WebSocketLike,
} from 'oasmock-sdk';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { expectNonEmptyString } from './_shared/assertions';
import { waitFor } from './_shared/async.js';
import {
  DEFAULT_TIMEOUTS,
  SERVER_ERRORS,
  TEST_API_PATHS,
  TEST_PREFIXES,
} from './_shared/constants';
import { startOASMockServer } from './_shared/fixtures.js';
import { createControllableWsFactory, createTrackingWsFactory } from './_shared/websocket';

describe('SDK Integration', () => {
  let server: Awaited<ReturnType<typeof startOASMockServer>>;
  let sdk: MockSDK;

  beforeEach(async () => {
    server = await startOASMockServer();
    sdk = new MockSDK(server.baseUrl);
  }, DEFAULT_TIMEOUTS.SERVER_START);

  afterEach(async () => {
    sdk?.close();
    if (server) {
      await server.stop();
    }
  }, DEFAULT_TIMEOUTS.SERVER_STOP);

  /*
  Scenario: Mocking simple GET endpoint
  Given running OASMock server with test API
  When SDK creates mock for /ping GET endpoint
  Then requests to /ping receive mocked response
  */
  it('should mock a simple GET response', async () => {
    const exampleId = await sdk.onRequest(TEST_API_PATHS.PING, 'GET').respondWith({
      code: 200,
      body: { message: 'mocked pong' },
    });

    expectNonEmptyString(exampleId);

    const response = await fetch(`${server.baseUrl}${TEST_API_PATHS.PING}`);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data).toEqual({ message: 'mocked pong' });
  });

  /*
  Scenario: Mocking endpoint without explicit code
  Given running OASMock server with test API
  When SDK creates mock for /ping without specifying code
  Then server accepts the example and returns 200 by default
  */
  it('should default code to 200 when omitted', async () => {
    const exampleId = await sdk.onRequest(TEST_API_PATHS.PING, 'GET').respondWith({
      body: { message: 'default status' },
    });

    expectNonEmptyString(exampleId);

    const response = await fetch(`${server.baseUrl}${TEST_API_PATHS.PING}`);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data).toEqual({ message: 'default status' });
  });

  /*
  Scenario: Using one-time mock example
  Given running OASMock server
  When SDK creates one-time mock for /ping
  Then first request receives mocked response, second receives default or error
  */
  it('should support one-time examples', async () => {
    const exampleId = await sdk.onRequest(TEST_API_PATHS.PING, 'GET').respondWithOnce({
      code: 200,
      body: { message: 'one time' },
    });

    expectNonEmptyString(exampleId);

    const response1 = await fetch(`${server.baseUrl}${TEST_API_PATHS.PING}`);
    const data1 = await response1.json();
    expect(data1).toEqual({ message: 'one time' });

    const response2 = await fetch(`${server.baseUrl}${TEST_API_PATHS.PING}`);
    const data2 = await response2.json();
    expect(data2).not.toEqual({ message: 'one time' });
  });

  /*
  Scenario: Mocking endpoint with query parameter conditions
  Given running OASMock server
  When SDK creates mock conditioned on query parameter test=value
  Then requests with matching query parameter receive mocked response
  */
  it('should mock with query parameters', async () => {
    await sdk
      .onRequest(TEST_API_PATHS.PING)
      .withSearchParams({ test: 'value' })
      .respondWith({
        code: 200,
        body: { query: 'matched' },
      });

    const response = await fetch(`${server.baseUrl}${TEST_API_PATHS.PING}?test=value`);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data).toEqual({ query: 'matched' });
  });

  /*
  Scenario: Retrieving request history from mock server
  Given running OASMock server with mocked endpoint
  When multiple requests are made to mocked endpoint
  Then SDK can retrieve request history filtered by path
  */
  it('should retrieve request history', async () => {
    await sdk.onRequest(TEST_API_PATHS.PING).respondWith({ code: 200 });

    await fetch(`${server.baseUrl}${TEST_API_PATHS.PING}`);
    await fetch(`${server.baseUrl}${TEST_API_PATHS.PING}`);

    const history = await sdk.getRequestList({ path: TEST_API_PATHS.PING });

    expect(history).toHaveLength(2);
    expect(history[0]?.url).toContain(TEST_API_PATHS.PING);
    expect(history[0]?.method).toBe('GET');
  });

  /*
  Scenario: Mock example with TTL expires after duration
  Given running OASMock server
  When SDK creates mock for /ping with ttl of 1 second
  Then mocked response is served immediately and stops after TTL expires
  */
  it('should expire mock example after ttl', async () => {
    const exampleId = await sdk.onRequest(TEST_API_PATHS.PING, 'GET').respondWith({
      code: 200,
      body: { message: 'mocked ttl' },
      ttl: 1,
    });

    expectNonEmptyString(exampleId);

    const immediate = await fetch(`${server.baseUrl}${TEST_API_PATHS.PING}`);
    const immediateData = await immediate.json();
    expect(immediate.status).toBe(200);
    expect(immediateData).toEqual({ message: 'mocked ttl' });

    const expired = await waitFor(async () => {
      const response = await fetch(`${server.baseUrl}${TEST_API_PATHS.PING}`);
      const data = (await response.json()) as { error?: unknown };
      return data.error === SERVER_ERRORS.NO_EXAMPLE_AVAILABLE.error ? data : undefined;
    }, 5000);

    expect(expired).toEqual(SERVER_ERRORS.NO_EXAMPLE_AVAILABLE);
  });

  /*
  Scenario: SDK base URL normalization with trailing slash
  Given running OASMock server
  When SDK is instantiated with base URL containing trailing slash
  Then SDK works correctly (normalization handled internally)
  */
  it('should normalize base URL with trailing slash', async () => {
    const sdkWithSlash = new MockSDK(`${server.baseUrl}/`);
    const exampleId = await sdkWithSlash.onRequest(TEST_API_PATHS.PING).respondWith({
      code: 200,
      body: { normalized: true },
    });

    expectNonEmptyString(exampleId);

    const response = await fetch(`${server.baseUrl}${TEST_API_PATHS.PING}`);
    const data = await response.json();
    expect(data.normalized).toBe(true);
  });

  /*
  Scenario: Managing state through the state facade
  Given a mock example conditioned on state
  When the SDK writes state and clears it
  Then the stateful example matches only while the state value is present
  */
  it('should manage state through the state facade', async () => {
    await sdk.state.set({ greeting: 'hello' });

    expect(await sdk.state.get()).toEqual({ greeting: 'hello' });
    expect(await sdk.state.list()).toEqual({ '': { greeting: 'hello' } });
    expect(
      await fetch(`${server.baseUrl}${TEST_API_PATHS.STATEFUL}`).then((r) => r.json())
    ).toEqual({
      message: 'state matched',
    });

    await sdk.state.clearNamespace('');
    expect(await sdk.state.get()).toEqual({});
    expect(
      await fetch(`${server.baseUrl}${TEST_API_PATHS.STATEFUL}`).then((r) => r.json())
    ).toEqual(SERVER_ERRORS.NO_EXAMPLE_AVAILABLE);
  });

  /*
  Scenario: Managing namespaced state and clearing all state
  Given state written to a schema-prefix namespace
  When the namespace is read, cleared, and all state is cleared
  Then values are isolated per namespace and removable
  */
  it('should manage namespaced state and clear all state', async () => {
    await sdk.state.set({ 'orders.count': { increment: 1 } }, TEST_PREFIXES.V1);
    await sdk.state.set({ 'orders.count': { increment: 2 } }, 'api/v2');

    expect(await sdk.state.get(TEST_PREFIXES.V1)).toEqual({ orders: { count: 1 } });
    expect(await sdk.state.get(`${TEST_PREFIXES.V1}/`)).toEqual({ orders: { count: 1 } });
    expect(await sdk.state.get('api/v2')).toEqual({ orders: { count: 2 } });
    expect(await sdk.state.list()).toMatchObject({
      [TEST_PREFIXES.V1]: { orders: { count: 1 } },
      'api/v2': { orders: { count: 2 } },
    });

    await sdk.state.clearNamespace(TEST_PREFIXES.V1);
    expect(await sdk.state.get(TEST_PREFIXES.V1)).toEqual({});
    expect(await sdk.state.get('api/v2')).toEqual({ orders: { count: 2 } });

    await sdk.state.clearAll();
    expect(await sdk.state.list()).toEqual({});
  });

  /*
  Scenario: Managing state for a prefixed mock schema
  Given an OASMock server started with the schema prefix /v1
  When the SDK writes state using the raw namespace /v1
  Then the prefixed mock example reads that state and matches
  */
  it('should manage state for a prefixed schema namespace', async () => {
    await server.stop();
    server = await startOASMockServer({ prefix: TEST_PREFIXES.V1 });
    sdk = new MockSDK(server.baseUrl);

    await sdk.state.set({ greeting: 'hello' }, TEST_PREFIXES.V1);

    expect(await sdk.state.get(TEST_PREFIXES.V1)).toEqual({ greeting: 'hello' });
    expect((await sdk.state.list())[TEST_PREFIXES.V1]).toEqual({ greeting: 'hello' });
    expect(
      await fetch(`${server.baseUrl}${TEST_PREFIXES.V1}${TEST_API_PATHS.STATEFUL}`).then((r) =>
        r.json()
      )
    ).toEqual({
      message: 'state matched',
    });

    await sdk.state.clearNamespace(TEST_PREFIXES.V1);
    expect(await sdk.state.get(TEST_PREFIXES.V1)).toEqual({});
    expect(
      await fetch(`${server.baseUrl}${TEST_PREFIXES.V1}${TEST_API_PATHS.STATEFUL}`).then((r) =>
        r.json()
      )
    ).toEqual(SERVER_ERRORS.NO_EXAMPLE_AVAILABLE);
  });

  /*
  Scenario: Querying request history with v0.1.3 filters
  Given requests with query and JSON bodies
  When the SDK filters history by path glob, query field, body field, and sequence cursor
  Then matching records are returned newest-first with v0.1.3 metadata
  */
  it('should query request history with v0.1.3 filters', async () => {
    await fetch(`${server.baseUrl}${TEST_API_PATHS.ECHO}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'checkout' }),
    });
    await fetch(`${server.baseUrl}${TEST_API_PATHS.PING}?test=value`);

    const bodyMatches = await sdk.getRequestList({
      pathGlob: TEST_API_PATHS.ECHO,
      method: 'POST',
      protocol: 'http',
      bodyFields: { kind: 'checkout' },
    });

    expect(bodyMatches).toHaveLength(1);
    expect(bodyMatches[0]).toMatchObject({
      method: 'POST',
      protocol: 'http',
      direction: 'in',
    });
    expect(bodyMatches[0]?.url).toContain(TEST_API_PATHS.ECHO);
    expect(bodyMatches[0]?.seq).toEqual(expect.any(Number));

    const queryMatches = await sdk.getRequestList({
      pathPrefix: TEST_API_PATHS.PING,
      queryFields: { test: 'value' },
    });
    expect(queryMatches).toHaveLength(1);

    const newestFirst = await sdk.getRequestList({
      pathPrefix: '/',
      order: 'desc',
      limit: 2,
    });
    expect(newestFirst).toHaveLength(2);
    const newestSeq = newestFirst[0]?.seq ?? -1;
    const olderSeq = newestFirst[1]?.seq ?? -1;
    expect(newestSeq).toBeGreaterThan(olderSeq);

    const oldestFirst = await sdk.getRequestList({ order: 'asc', limit: 1 });
    expect(oldestFirst).toHaveLength(1);

    const management = await sdk.getRequestList({ pathPrefix: '/_mock' });
    expect(management).toHaveLength(0);
  });

  /*
  Scenario: Delaying a sync dynamic example locally
  Given a dynamic sync example with a local delay
  When the endpoint is requested
  Then the response is delayed by the configured duration
  */
  it('should delay a sync dynamic response', async () => {
    await sdk.onRequest(TEST_API_PATHS.DELAYED).respondWith({
      body: { message: 'delayed' },
      delay: '120ms',
    });

    const started = Date.now();
    const response = await fetch(`${server.baseUrl}${TEST_API_PATHS.DELAYED}`);
    const elapsed = Date.now() - started;

    expect(await response.json()).toEqual({ message: 'delayed' });
    expect(elapsed).toBeGreaterThanOrEqual(80);
  });

  /*
  Scenario: Dropping a sync dynamic response transport
  Given a dynamic sync example that drops the transport
  When the endpoint is requested
  Then the request fails instead of receiving a response
  */
  it('should drop a sync dynamic response transport', async () => {
    await sdk.onRequest(TEST_API_PATHS.DELAYED).respondWith({ drop: 'reset' });

    await expect(fetch(`${server.baseUrl}${TEST_API_PATHS.DELAYED}`)).rejects.toThrow();
  });

  /*
  Scenario: Streaming live request, response, and example envelopes
  Given the management stream subscribed to lifecycle envelopes
  When a mocked HTTP request is made
  Then request.accepted, response.sent, and example.picked envelopes are correlated by requestId
  */
  it('should stream live request, response, and example envelopes', async () => {
    const exampleId = await sdk.onRequest(TEST_API_PATHS.PING).respondWith({
      body: { message: 'live' },
    });
    expectNonEmptyString(exampleId);
    const requests: Array<Record<string, unknown>> = [];
    const responses: Array<Record<string, unknown>> = [];
    const examples: Array<Record<string, unknown>> = [];

    let resolveLifecycleReady: (() => void) | undefined;
    const lifecycleReady = new Promise<void>((resolve) => {
      resolveLifecycleReady = resolve;
    });
    let resolveExampleReady: (() => void) | undefined;
    const exampleReady = new Promise<void>((resolve) => {
      resolveExampleReady = resolve;
    });
    const offLifecycle = sdk.on(
      { types: ['request', 'response', 'subscribed'], protocols: 'http' },
      (envelope) => {
        if (envelope.type === 'subscribed') {
          resolveLifecycleReady?.();
        } else if (envelope.type === 'request') {
          requests.push(envelope.request as Record<string, unknown>);
        } else if (envelope.type === 'response') {
          responses.push(envelope.response as Record<string, unknown>);
        }
      }
    );
    const offExample = sdk.on({ types: ['example', 'subscribed'] }, (envelope) => {
      if (envelope.type === 'subscribed') {
        resolveExampleReady?.();
      } else if (envelope.type === 'example') {
        examples.push(envelope.example as Record<string, unknown>);
      }
    });

    await Promise.all([lifecycleReady, exampleReady]);
    const response = await fetch(`${server.baseUrl}${TEST_API_PATHS.PING}`);
    expect(response.status).toBe(200);

    let request: Record<string, unknown> | undefined;
    let sent: Record<string, unknown> | undefined;
    let picked: Record<string, unknown> | undefined;
    const deadline = Date.now() + 3000;
    while ((!request || !sent || !picked) && Date.now() < deadline) {
      request = requests[0];
      sent = responses[0];
      picked = examples[0];
      if (!request || !sent || !picked) await new Promise((r) => setTimeout(r, 20));
    }

    expect(request?.method).toBe('GET');
    expect(request?.protocol).toBe('http');
    expect(sent?.requestId).toBe(request?.requestId);
    expect(sent?.statusCode).toBe(200);
    expect(picked?.requestId).toBe(request?.requestId);
    expect(picked?.exampleId).toBe(exampleId);

    offLifecycle();
    offExample();
  });

  /*
  Scenario: Filtering request envelopes by correlated request fields
  Given a stream subscribed to POST /echo requests with a body and query field
  When a non-matching POST and then a matching POST are sent
  Then only the matching request envelope is delivered
  */
  it('should filter request envelopes by method, path, body, and query', async () => {
    const requests: Array<{
      method?: string;
      resolvedPath?: string;
      query?: string;
      body?: unknown;
    }> = [];
    let resolveReady: (() => void) | undefined;
    const ready = new Promise<void>((resolve) => {
      resolveReady = resolve;
    });
    const off = sdk.on(
      {
        types: ['request', 'subscribed'],
        methods: ['POST'],
        pathGlobs: [TEST_API_PATHS.ECHO],
        bodyFields: { kind: 'checkout' },
        queryFields: { page: '2' },
      },
      (envelope) => {
        if (envelope.type === 'subscribed') {
          resolveReady?.();
        } else if (envelope.type === 'request') {
          requests.push(envelope.request);
        }
      }
    );
    await ready;

    await fetch(`${server.baseUrl}${TEST_API_PATHS.ECHO}?page=2`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'other' }),
    });
    await fetch(`${server.baseUrl}${TEST_API_PATHS.ECHO}?page=2`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'checkout' }),
    });

    const request = await waitFor(() => requests[0]);
    expect(request.method).toBe('POST');
    expect(request.resolvedPath).toBe(TEST_API_PATHS.ECHO);
    expect(request.query).toBe('page=2');
    expect(request.body).toEqual({ kind: 'checkout' });
    expect(requests).toHaveLength(1);
    off();
  });

  /*
  Scenario: Filtering response envelopes by correlated method, path prefix, and status code
  Given a stream subscribed to GET /ping responses with status 201
  When responses with 200 and 201 statuses are sent for /ping
  Then only the 201 response envelope is delivered
  */
  it('should filter response envelopes by method, path prefix, and response code', async () => {
    await sdk
      .onRequest(TEST_API_PATHS.PING)
      .withSearchParams({ variant: 'ok' })
      .respondWith({
        code: 200,
        body: { variant: 'ok' },
      });
    await sdk
      .onRequest(TEST_API_PATHS.PING)
      .withSearchParams({ variant: 'created' })
      .respondWith({
        code: 201,
        body: { variant: 'created' },
      });

    const responses: Array<{ statusCode?: number; requestId?: string }> = [];
    let resolveReady: (() => void) | undefined;
    const ready = new Promise<void>((resolve) => {
      resolveReady = resolve;
    });
    const off = sdk.on(
      {
        types: ['response', 'subscribed'],
        methods: ['GET'],
        pathPrefixes: [TEST_API_PATHS.PING],
        responseCodes: [201],
      },
      (envelope) => {
        if (envelope.type === 'subscribed') {
          resolveReady?.();
        } else if (envelope.type === 'response') {
          responses.push(envelope.response);
        }
      }
    );
    await ready;

    expect((await fetch(`${server.baseUrl}${TEST_API_PATHS.PING}?variant=ok`)).status).toBe(200);
    expect((await fetch(`${server.baseUrl}${TEST_API_PATHS.PING}?variant=created`)).status).toBe(
      201
    );

    const response = await waitFor(() => responses.find((item) => item.statusCode === 201));
    expect(response.statusCode).toBe(201);
    expect(typeof response.requestId).toBe('string');
    expect(responses).toHaveLength(1);
    off();
  });

  /*
  Scenario: Retrieving the newest request while ignoring offset
  Given multiple recorded requests for the same endpoint
  When getLastRequest is called with an offset and ascending order
  Then offset and order are ignored and the newest request is returned
  */
  it('should return the newest request from getLastRequest regardless of offset', async () => {
    await sdk.onRequest(TEST_API_PATHS.PING).respondWith({ code: 200 });

    await fetch(`${server.baseUrl}${TEST_API_PATHS.PING}?marker=first`);
    await fetch(`${server.baseUrl}${TEST_API_PATHS.PING}?marker=second`);

    const last = await sdk.getLastRequest({
      pathPrefix: TEST_API_PATHS.PING,
      offset: 10,
      order: 'asc',
      limit: 10,
    });

    expect(last).toBeDefined();
    expect(last?.url).toContain('marker=second');
    expect(last?.method).toBe('GET');
  });

  /*
  Scenario: Paging request history with fromSeq
  Given several recorded requests for an endpoint
  When getRequestList requests an ascending page and then continues after its last seq
  Then only records with newer sequence numbers are returned
  */
  it('should page request history with fromSeq', async () => {
    await sdk.onRequest(TEST_API_PATHS.PING).respondWith({ code: 200 });

    await fetch(`${server.baseUrl}${TEST_API_PATHS.PING}?page=1`);
    await fetch(`${server.baseUrl}${TEST_API_PATHS.PING}?page=2`);
    await fetch(`${server.baseUrl}${TEST_API_PATHS.PING}?page=3`);

    const firstPage = await sdk.getRequestList({
      pathPrefix: TEST_API_PATHS.PING,
      order: 'asc',
      limit: 2,
    });
    expect(firstPage).toHaveLength(2);
    const cursor = firstPage[1]?.seq;
    if (cursor === undefined) throw new Error('Expected a seq cursor');

    const nextPage = await sdk.getRequestList({
      pathPrefix: TEST_API_PATHS.PING,
      order: 'asc',
      fromSeq: cursor,
      limit: 10,
    });

    expect(nextPage).toHaveLength(1);
    for (const item of nextPage) {
      expect(item.seq).toBeGreaterThan(cursor);
      expect(item.url).toContain('page=3');
    }
  });

  /*
  Scenario: Building request conditions from condition keys
  Given a running OASMock server
  When the SDK derives condition keys and registers a withCondition mock for a query parameter
  Then the derived keys match the runtime expression format and matching requests use the mock
  */
  it('should build request conditions from toConditionKey', async () => {
    expect(MockSDK.toConditionKey('query', 'id')).toBe('{$request.query.id}');
    expect(MockSDK.toConditionKey('event', 'name')).toBe('{$event.name}');
    expect(() => MockSDK.toConditionKey('unsupported', 'value')).toThrow(OASMockValidationError);

    const exampleId = await sdk
      .onRequest(TEST_API_PATHS.PING)
      .withCondition('query', 'id', '42')
      .respondWith({ body: { message: 'condition matched' } });
    expectNonEmptyString(exampleId);

    const response = await fetch(`${server.baseUrl}${TEST_API_PATHS.PING}?id=42`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ message: 'condition matched' });
  });

  /*
  Scenario: Injecting a wsFactory and disposing management streams
  Given an SDK configured with a tracking wsFactory
  When the management stream is subscribed to and disposed repeatedly
  Then the factory opens the stream URL, disposal closes the socket safely, and a new subscription reconnects
  */
  it('should use wsFactory and dispose management streams safely', async () => {
    const { wsFactory, sockets, urls } = createTrackingWsFactory();
    sdk.close();
    sdk = new MockSDK(server.baseUrl, { wsFactory });

    let resolveFirstReady: (() => void) | undefined;
    const firstReady = new Promise<void>((resolve) => {
      resolveFirstReady = resolve;
    });
    sdk.onType('subscribed', () => resolveFirstReady?.());
    await firstReady;

    expect(urls).toEqual([
      `${server.baseUrl.replace(/^http/, 'ws')}/_mock/stream?types=subscribed`,
    ]);
    expect(sockets).toHaveLength(1);
    sdk.dispose();
    sdk.dispose();
    sdk.close();
    await waitFor(() => (sockets[0]?.readyState !== WebSocket.OPEN ? true : undefined));

    let resolveSecondReady: (() => void) | undefined;
    const secondReady = new Promise<void>((resolve) => {
      resolveSecondReady = resolve;
    });
    sdk.onType('subscribed', () => resolveSecondReady?.());
    await secondReady;

    expect(sockets).toHaveLength(2);
    expect(urls).toHaveLength(2);
    sdk.close();
    await waitFor(() => (sockets[1]?.readyState !== WebSocket.OPEN ? true : undefined));
  });

  /*
  Scenario: Reporting subscriber handler failures through onStreamError
  Given an SDK configured with an onStreamError hook and an event subscription
  When a fired event handler throws and another event fires
  Then the hook receives the error and subsequent event delivery continues
  */
  it('should report stream handler failures and keep delivering', async () => {
    const errors: Error[] = [];
    const received: string[] = [];
    let resolveReady: (() => void) | undefined;
    const ready = new Promise<void>((resolve) => {
      resolveReady = resolve;
    });
    sdk.close();
    sdk = new MockSDK(server.baseUrl, { onStreamError: (error) => errors.push(error) });
    const off = sdk.on({ types: ['event', 'subscribed'] }, (envelope) => {
      if (envelope.type === 'subscribed') {
        resolveReady?.();
        return;
      }
      if (envelope.type !== 'event') return;
      const name = envelope.event.name ?? '';
      received.push(name);
      if (name === 'stream.error') {
        throw new Error('subscriber failed');
      }
    });
    await ready;

    await sdk.fireEvent('stream.error', { payload: {} });
    const error = await waitFor(() => errors[0]);
    expect(error.message).toBe('subscriber failed');

    await sdk.fireEvent('stream.after-error', { payload: {} });
    await waitFor(() => (received.includes('stream.after-error') ? true : undefined));
    expect(received).toEqual(['stream.error', 'stream.after-error']);
    expect(errors).toHaveLength(1);
    off();
  });

  /*
  Scenario: Reporting malformed inbound frames through onStreamDebug
  Given an SDK whose wsFactory injects malformed frames alongside the real stream
  When a subscription is opened and an event fires
  Then ignored frames are reported to onStreamDebug without errors or interrupted delivery
  */
  it('should report malformed stream frames without interrupting delivery', async () => {
    const debugRecords: IStreamDebugRecord[] = [];
    const errors: Error[] = [];
    const wsFactory = (url: string): WebSocketLike => {
      const socket = new WebSocket(url);
      const messageListeners: Array<(event: unknown) => void> = [];
      socket.addEventListener('open', () => {
        queueMicrotask(() => {
          for (const listener of messageListeners) {
            listener({ data: '{invalid-json' });
            listener({ data: 42 });
          }
        });
      });
      return {
        addEventListener(type, listener) {
          if (type === 'message') {
            messageListeners.push(listener);
          }
          socket.addEventListener(type, (event) => listener(event));
        },
        close(code, reason) {
          socket.close(code, reason);
        },
      };
    };
    sdk.close();
    sdk = new MockSDK(server.baseUrl, {
      wsFactory,
      onStreamDebug: (record) => debugRecords.push(record),
      onStreamError: (error) => errors.push(error),
    });

    const events: string[] = [];
    let resolveReady: (() => void) | undefined;
    const ready = new Promise<void>((resolve) => {
      resolveReady = resolve;
    });
    const off = sdk.on({ types: ['event', 'subscribed'], events: ['stream.debug'] }, (envelope) => {
      if (envelope.type === 'subscribed') {
        resolveReady?.();
      } else if (envelope.type === 'event') {
        events.push(envelope.event.name ?? '');
      }
    });
    await ready;
    await waitFor(() => (debugRecords.length >= 2 ? true : undefined));

    await sdk.fireEvent('stream.debug', { payload: {} });
    await waitFor(() => (events.includes('stream.debug') ? true : undefined));

    expect(events).toEqual(['stream.debug']);
    expect(debugRecords.map((record) => record.reason)).toEqual([
      'invalid-json',
      'unsupported-data',
    ]);
    expect(errors).toEqual([]);
    off();
  });

  /*
  Scenario: Reconnecting an unexpectedly closed management stream
  Given an active management stream subscription
  When the underlying socket closes unexpectedly
  Then the SDK reconnects after the backoff delay and delivers subsequent events
  */
  it('should reconnect with backoff after an unexpected stream close', async () => {
    const { wsFactory, handles } = createControllableWsFactory();
    const errors: Error[] = [];
    const events: string[] = [];
    let subscribedCount = 0;
    sdk.close();
    sdk = new MockSDK(server.baseUrl, {
      wsFactory,
      onStreamError: (error) => errors.push(error),
    });
    const off = sdk.on(
      { types: ['event', 'subscribed'], events: ['stream.reconnect'] },
      (envelope) => {
        if (envelope.type === 'subscribed') {
          subscribedCount += 1;
        } else if (envelope.type === 'event') {
          events.push(envelope.event.name ?? '');
        }
      }
    );
    await waitFor(() => (subscribedCount === 1 ? true : undefined));
    expect(handles).toHaveLength(1);

    const closedAt = Date.now();
    handles[0]?.raw.close(4000, 'test reconnect');
    handles[0]?.emitClose({ code: 4000, reason: 'test reconnect' });
    await waitFor(() => (handles[1] ? true : undefined), 3000);
    const elapsed = Date.now() - closedAt;

    expect(handles).toHaveLength(2);
    expect(elapsed).toBeGreaterThanOrEqual(450);
    await waitFor(() => (subscribedCount >= 2 ? true : undefined), 3000);
    await sdk.fireEvent('stream.reconnect', { payload: {} });
    await waitFor(() => (events.includes('stream.reconnect') ? true : undefined));
    expect(events).toEqual(['stream.reconnect']);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.message).toContain('Management stream closed unexpectedly');
    off();
  });
});
