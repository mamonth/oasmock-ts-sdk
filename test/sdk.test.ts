/*
Scenario: SDK integration with running OASMock server
Given a running OASMock server
When SDK is used to mock responses
Then mocked responses are returned for matching requests
And request history can be retrieved

Related spec scenarios: RS.SDK.1, RS.SDK.2, RS.SDK.3
*/

import { MockSDK } from 'oasmock-sdk';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { waitFor } from './_shared/async.js';
import { DEFAULT_TIMEOUTS } from './_shared/constants';
import { startOASMockServer } from './_shared/fixtures.js';

describe('SDK Integration', () => {
  let server: Awaited<ReturnType<typeof startOASMockServer>>;
  let sdk: MockSDK;

  beforeEach(async () => {
    server = await startOASMockServer();
    sdk = new MockSDK(server.baseUrl);
  }, DEFAULT_TIMEOUTS.SERVER_START);

  afterEach(async () => {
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
    const exampleId = await sdk.onRequest('/ping', 'GET').respondWith({
      code: 200,
      body: { message: 'mocked pong' },
    });

    expect(exampleId).toBeTruthy();

    const response = await fetch(`${server.baseUrl}/ping`);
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
    const exampleId = await sdk.onRequest('/ping', 'GET').respondWith({
      body: { message: 'default status' },
    });

    expect(exampleId).toBeTruthy();

    const response = await fetch(`${server.baseUrl}/ping`);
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
    const exampleId = await sdk.onRequest('/ping', 'GET').respondWithOnce({
      code: 200,
      body: { message: 'one time' },
    });

    expect(exampleId).toBeTruthy();

    const response1 = await fetch(`${server.baseUrl}/ping`);
    const data1 = await response1.json();
    expect(data1).toEqual({ message: 'one time' });

    const response2 = await fetch(`${server.baseUrl}/ping`);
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
      .onRequest('/ping')
      .withSearchParams({ test: 'value' })
      .respondWith({
        code: 200,
        body: { query: 'matched' },
      });

    const response = await fetch(`${server.baseUrl}/ping?test=value`);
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
    await sdk.onRequest('/ping').respondWith({ code: 200 });

    await fetch(`${server.baseUrl}/ping`);
    await fetch(`${server.baseUrl}/ping`);

    const history = await sdk.getRequestList({ path: '/ping' });

    expect(history.length).toBeGreaterThanOrEqual(2);
    expect(history[0]?.url).toContain('/ping');
    expect(history[0]?.method).toBe('GET');
  });

  /*
  Scenario: Mock example with TTL expires after duration
  Given running OASMock server
  When SDK creates mock for /ping with ttl of 1 second
  Then mocked response is served immediately and stops after TTL expires
  */
  it('should expire mock example after ttl', async () => {
    const exampleId = await sdk.onRequest('/ping', 'GET').respondWith({
      code: 200,
      body: { message: 'mocked ttl' },
      ttl: 1,
    });

    expect(exampleId).toBeTruthy();

    const immediate = await fetch(`${server.baseUrl}/ping`);
    const immediateData = await immediate.json();
    expect(immediateData).toEqual({ message: 'mocked ttl' });

    const deadline = Date.now() + 5000;
    let expired = false;
    while (Date.now() < deadline) {
      const response = await fetch(`${server.baseUrl}/ping`);
      const data = await response.json();
      if (JSON.stringify(data) !== JSON.stringify({ message: 'mocked ttl' })) {
        expired = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }

    expect(expired).toBe(true);
  });

  /*
  Scenario: SDK base URL normalization with trailing slash
  Given running OASMock server
  When SDK is instantiated with base URL containing trailing slash
  Then SDK works correctly (normalization handled internally)
  */
  it('should normalize base URL with trailing slash', async () => {
    const sdkWithSlash = new MockSDK(`${server.baseUrl}/`);
    const exampleId = await sdkWithSlash.onRequest('/ping').respondWith({
      code: 200,
      body: { normalized: true },
    });

    expect(exampleId).toBeTruthy();

    const response = await fetch(`${server.baseUrl}/ping`);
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
    expect(await fetch(`${server.baseUrl}/stateful`).then((r) => r.json())).toEqual({
      message: 'state matched',
    });

    await sdk.state.clearNamespace('');
    expect(await sdk.state.get()).toEqual({});
    expect(await fetch(`${server.baseUrl}/stateful`).then((r) => r.json())).toEqual({
      error: 'No example available',
    });
  });

  /*
  Scenario: Managing namespaced state and clearing all state
  Given state written to a schema-prefix namespace
  When the namespace is read, cleared, and all state is cleared
  Then values are isolated per namespace and removable
  */
  it('should manage namespaced state and clear all state', async () => {
    await sdk.state.set({ 'orders.count': { increment: 1 } }, '/v1');
    await sdk.state.set({ 'orders.count': { increment: 2 } }, 'api/v2');

    expect(await sdk.state.get('/v1')).toEqual({ orders: { count: 1 } });
    expect(await sdk.state.get('/v1/')).toEqual({ orders: { count: 1 } });
    expect(await sdk.state.get('api/v2')).toEqual({ orders: { count: 2 } });
    expect(await sdk.state.list()).toMatchObject({
      '/v1': { orders: { count: 1 } },
      'api/v2': { orders: { count: 2 } },
    });

    await sdk.state.clearNamespace('/v1');
    expect(await sdk.state.get('/v1')).toEqual({});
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
    server = await startOASMockServer({ prefix: '/v1' });
    sdk = new MockSDK(server.baseUrl);

    await sdk.state.set({ greeting: 'hello' }, '/v1');

    expect(await sdk.state.get('/v1')).toEqual({ greeting: 'hello' });
    expect((await sdk.state.list())['/v1']).toEqual({ greeting: 'hello' });
    expect(await fetch(`${server.baseUrl}/v1/stateful`).then((r) => r.json())).toEqual({
      message: 'state matched',
    });

    await sdk.state.clearNamespace('/v1');
    expect(await sdk.state.get('/v1')).toEqual({});
    expect(await fetch(`${server.baseUrl}/v1/stateful`).then((r) => r.json())).toEqual({
      error: 'No example available',
    });
  });

  /*
  Scenario: Querying request history with v0.1.3 filters
  Given requests with query and JSON bodies
  When the SDK filters history by path glob, query field, body field, and sequence cursor
  Then matching records are returned newest-first with v0.1.3 metadata
  */
  it('should query request history with v0.1.3 filters', async () => {
    await fetch(`${server.baseUrl}/echo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'checkout' }),
    });
    await fetch(`${server.baseUrl}/ping?test=value`);

    const bodyMatches = await sdk.getRequestList({
      pathGlob: '/echo',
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
    expect(bodyMatches[0]?.url).toContain('/echo');
    expect(bodyMatches[0]?.seq).toEqual(expect.any(Number));

    const queryMatches = await sdk.getRequestList({
      pathPrefix: '/ping',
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
    await sdk.onRequest('/delayed').respondWith({
      body: { message: 'delayed' },
      delay: '120ms',
    });

    const started = Date.now();
    const response = await fetch(`${server.baseUrl}/delayed`);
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
    await sdk.onRequest('/delayed').respondWith({ drop: 'reset' });

    await expect(fetch(`${server.baseUrl}/delayed`)).rejects.toThrow();
  });

  /*
  Scenario: Streaming live request, response, and example envelopes
  Given the management stream subscribed to lifecycle envelopes
  When a mocked HTTP request is made
  Then request.accepted, response.sent, and example.picked envelopes are correlated by requestId
  */
  it('should stream live request, response, and example envelopes', async () => {
    const exampleId = await sdk.onRequest('/ping').respondWith({ body: { message: 'live' } });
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
    const response = await fetch(`${server.baseUrl}/ping`);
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
        pathGlobs: ['/echo'],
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

    await fetch(`${server.baseUrl}/echo?page=2`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'other' }),
    });
    await fetch(`${server.baseUrl}/echo?page=2`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'checkout' }),
    });

    const request = await waitFor(() => requests[0]);
    expect(request.method).toBe('POST');
    expect(request.resolvedPath).toBe('/echo');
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
      .onRequest('/ping')
      .withSearchParams({ variant: 'ok' })
      .respondWith({
        code: 200,
        body: { variant: 'ok' },
      });
    await sdk
      .onRequest('/ping')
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
        pathPrefixes: ['/ping'],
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

    expect((await fetch(`${server.baseUrl}/ping?variant=ok`)).status).toBe(200);
    expect((await fetch(`${server.baseUrl}/ping?variant=created`)).status).toBe(201);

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
    await sdk.onRequest('/ping').respondWith({ code: 200 });

    await fetch(`${server.baseUrl}/ping?marker=first`);
    await fetch(`${server.baseUrl}/ping?marker=second`);

    const last = await sdk.getLastRequest({
      pathPrefix: '/ping',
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
    await sdk.onRequest('/ping').respondWith({ code: 200 });

    await fetch(`${server.baseUrl}/ping?page=1`);
    await fetch(`${server.baseUrl}/ping?page=2`);
    await fetch(`${server.baseUrl}/ping?page=3`);

    const firstPage = await sdk.getRequestList({
      pathPrefix: '/ping',
      order: 'asc',
      limit: 2,
    });
    expect(firstPage).toHaveLength(2);
    const cursor = firstPage[1]?.seq;
    if (cursor === undefined) throw new Error('Expected a seq cursor');

    const nextPage = await sdk.getRequestList({
      pathPrefix: '/ping',
      order: 'asc',
      fromSeq: cursor,
      limit: 10,
    });

    expect(nextPage.length).toBeGreaterThanOrEqual(1);
    for (const item of nextPage) {
      expect(item.seq).toBeGreaterThan(cursor);
      expect(item.url).toContain('page=3');
    }
  });
});
