import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OASMockApiError, OASMockValidationError } from './errors';
import { MockSDK } from './mock-sdk';
import { captureError, captureRejection } from './test-support/errors';
import type {
  IAsyncExampleRequest,
  IClearExamplesOptions,
  IDisconnectOptions,
  IFireEventOptions,
  IGetRequestHistoryOptions,
  IMockSDKOptions,
  IPushMessageOptions,
  IRequestConditions,
  IResponseData,
  IStreamFilters,
  TMethod,
  TStateValues,
  Unsubscribe,
  WebSocketLike,
} from './types';

const BASE_URL = 'http://localhost:19191';
const MOCK_PREFIX = '/_mock';

interface IRecordedCall {
  readonly method: string;
  readonly url: URL;
  readonly path: string;
  readonly query: URLSearchParams;
  readonly body: unknown;
  readonly signal: AbortSignal;
}

type TRouteHandler = (call: IRecordedCall) => Response | Promise<Response>;

function jsonResponse(body: unknown = {}, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function parseBody(text: string): unknown {
  if (text.length === 0) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function defaultResponse(call: IRecordedCall): Response {
  if (call.method === 'GET' && call.path === `${MOCK_PREFIX}/requests`) {
    return jsonResponse({ data: [] });
  }
  if (call.method === 'GET' && call.path === `${MOCK_PREFIX}/async/consumers`) {
    return jsonResponse({ consumers: [] });
  }
  if (call.method === 'GET' && call.path.startsWith(`${MOCK_PREFIX}/state`)) {
    return jsonResponse({ data: {} });
  }
  return jsonResponse({ success: true });
}

class FetchHarness {
  readonly calls: IRecordedCall[] = [];
  readonly fetch: typeof fetch;
  private readonly routes: Array<{ method: string; path: string; handler: TRouteHandler }> = [];

  constructor() {
    const handle = this.handle.bind(this);
    this.fetch = vi.fn((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const request = input instanceof Request ? input : new Request(input, init);
      return handle(request);
    }) as unknown as typeof fetch;
  }

  on(method: string, path: string, handler: TRouteHandler): this {
    this.routes.push({ method: method.toUpperCase(), path, handler });
    return this;
  }

  reply(method: string, path: string, body: unknown, status = 200): this {
    return this.on(method, path, () => jsonResponse(body, status));
  }

  callsFor(method: string, path?: string): IRecordedCall[] {
    const normalizedMethod = method.toUpperCase();
    return this.calls.filter(
      (call) => call.method === normalizedMethod && (path === undefined || call.path === path)
    );
  }

  requireCall(index = -1): IRecordedCall {
    const call = this.calls.at(index);
    if (!call) {
      throw new Error('Expected a recorded fetch call');
    }
    return call;
  }

  private async handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const text = await request.text();
    const call: IRecordedCall = {
      method: request.method.toUpperCase(),
      url,
      path: url.pathname,
      query: url.searchParams,
      body: parseBody(text),
      signal: request.signal,
    };
    this.calls.push(call);
    const handler = this.findRoute(call);
    return handler ? await handler(call) : defaultResponse(call);
  }

  private findRoute(call: IRecordedCall): TRouteHandler | undefined {
    for (let index = this.routes.length - 1; index >= 0; index -= 1) {
      const route = this.routes[index];
      if (route && route.method === call.method && route.path === call.path) {
        return route.handler;
      }
    }
    return undefined;
  }
}

class FakeSocket implements WebSocketLike {
  readonly closeCalls: Array<{ code?: number; reason?: string }> = [];
  private readonly listeners = new Map<string, Set<(event: unknown) => void>>();

  constructor(readonly url: string) {}

  get closed(): boolean {
    return this.closeCalls.length > 0;
  }

  addEventListener(
    type: 'open' | 'message' | 'close' | 'error',
    listener: (event: unknown) => void
  ): void {
    const listeners = this.listeners.get(type) ?? new Set();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }

  emit(type: 'open' | 'message' | 'close' | 'error', event: unknown): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) {
      listener(event);
    }
  }

  emitMessage(envelope: unknown): void {
    this.emit('message', {
      data: typeof envelope === 'string' ? envelope : JSON.stringify(envelope),
    });
  }

  close(code?: number, reason?: string): void {
    this.closeCalls.push({ code, reason });
  }
}

class WsHarness {
  readonly sockets: FakeSocket[] = [];
  readonly wsFactory = vi.fn((url: string): WebSocketLike => {
    const socket = new FakeSocket(url);
    this.sockets.push(socket);
    return socket;
  });

  reset(): void {
    this.sockets.length = 0;
    this.wsFactory.mockClear();
  }

  requireSocket(index = -1): FakeSocket {
    const socket = this.sockets.at(index);
    if (!socket) {
      throw new Error('Expected a management stream socket');
    }
    return socket;
  }
}

function socketQuery(socket: FakeSocket): Record<string, string> {
  return Object.fromEntries(new URL(socket.url).searchParams);
}

class ScopedCustomMockSDK extends MockSDK {
  protected override createScopeInstance(options?: IMockSDKOptions): ScopedCustomMockSDK {
    return this.buildScope(ScopedCustomMockSDK, options);
  }

  custom(): string {
    return 'custom';
  }
}

let fetchHarness: FetchHarness;
let wsHarness: WsHarness;
let sdk: MockSDK;

beforeEach(() => {
  fetchHarness = new FetchHarness();
  wsHarness = new WsHarness();
  sdk = new MockSDK(BASE_URL, {
    fetch: fetchHarness.fetch,
    wsFactory: wsHarness.wsFactory,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('MockSDK', () => {
  describe('toConditionKey', () => {
    /*
    Scenario: Building a condition key through the SDK static helper
    Given condition type 'query' and value 'id'
    When MockSDK.toConditionKey is called
    Then returns the runtime expression {$request.query.id}
    */
    it('should create a request query condition key', () => {
      expect(MockSDK.toConditionKey('query', 'id')).toBe('{$request.query.id}');
    });

    /*
    Scenario: Rejecting an invalid condition type through the static helper
    Given an unsupported condition type and value
    When MockSDK.toConditionKey is called
    Then throws OASMockValidationError
    */
    it('should throw OASMockValidationError for an invalid condition type', () => {
      expect(() => MockSDK.toConditionKey('invalid', 'value')).toThrow(OASMockValidationError);
    });
  });

  describe('constructor', () => {
    /*
    Scenario: Normalizing base URLs for HTTP control calls
    Given base URLs with and without a trailing slash
    When the SDK issues an HTTP control request
    Then the request targets the normalized /_mock endpoint
    */
    it.each([
      ['without trailing slash', 'http://localhost:19191'],
      ['with trailing slash', 'http://localhost:19191/'],
    ])('should normalize a base URL %s', async (_label, baseUrl) => {
      const localFetch = new FetchHarness();
      const target = new MockSDK(baseUrl, { fetch: localFetch.fetch });

      await target.getRequestList();

      expect(localFetch.requireCall().url.href).toBe('http://localhost:19191/_mock/requests');
    });

    /*
    Scenario: Routing HTTP control calls through a custom fetch
    Given a custom fetch implementation
    When the SDK issues an HTTP control request
    Then the custom fetch receives the request
    */
    it('should route HTTP control calls through a custom fetch', async () => {
      const localFetch = new FetchHarness();
      const target = new MockSDK(BASE_URL, { fetch: localFetch.fetch });

      await target.getRequestList();

      expect(localFetch.calls).toHaveLength(1);
      expect(localFetch.requireCall().path).toBe('/_mock/requests');
    });

    /*
    Scenario: Constructing with null options
    Given null passed as the options argument from JavaScript
    When MockSDK is constructed and issues a request
    Then no raw TypeError is thrown and the default transport is used
    */
    it('should safely ignore null options', async () => {
      const localFetch = new FetchHarness();
      vi.stubGlobal('fetch', localFetch.fetch);

      const target = new MockSDK(BASE_URL, null as unknown as IMockSDKOptions);

      await expect(target.getRequestList()).resolves.toEqual([]);
      expect(localFetch.calls).toHaveLength(1);
    });

    /*
    Scenario: Rejecting malformed constructor base URLs
    Given non-string, relative, non-HTTP, query, or hash base URLs
    When MockSDK is constructed
    Then it throws OASMockValidationError before issuing any HTTP request
    */
    it.each<[string, unknown]>([
      ['non-string number', 123],
      ['empty string', ''],
      ['relative path', '/api'],
      ['FTP URL', 'ftp://example.com'],
      ['query string', 'http://localhost:19191?x=1'],
      ['hash fragment', 'http://localhost:19191#frag'],
    ])('should reject %s base URL', (_name, baseUrl) => {
      const localFetch = new FetchHarness();

      const error = captureError(() => new MockSDK(baseUrl as string, { fetch: localFetch.fetch }));

      expect(error).toBeInstanceOf(OASMockValidationError);
      expect(localFetch.calls).toHaveLength(0);
    });

    /*
    Scenario: Rejecting malformed constructor options
    Given non-object options, unknown keys, or wrong field types
    When MockSDK is constructed
    Then it throws OASMockValidationError before issuing any HTTP request
    */
    it.each<[string, unknown]>([
      ['number options', 123],
      ['array options', []],
      ['unknown key', { typo: true }],
      ['unknown key with undefined value', { trackExamples: undefined, typo: undefined }],
      ['fetch number', { fetch: 123 }],
      ['wsFactory string', { wsFactory: 'x' }],
      ['trackExamples string', { trackExamples: 'false' }],
      ['onStreamError number', { onStreamError: 123 }],
      ['onStreamDebug boolean', { onStreamDebug: true }],
    ])('should reject %s', (_name, options) => {
      const localFetch = new FetchHarness();

      const error = captureError(() => new MockSDK(BASE_URL, options as IMockSDKOptions));

      expect(error).toBeInstanceOf(OASMockValidationError);
      expect(localFetch.calls).toHaveLength(0);
    });
  });

  describe('onRequest', () => {
    /*
    Scenario: Starting request builder with path and method
    Given a SDK instance and path '/test' with method 'POST'
    When onRequest is called
    Then returns MockSDKRequest builder with correct path and method
    */
    it('should return MockSDKRequest builder with path and method', () => {
      const request = sdk.onRequest('/test', 'POST');

      expect(request.conditions).toMatchObject({ path: '/test', method: 'POST' });
    });

    /*
    Scenario: Starting request builder without method
    Given a SDK instance and path '/test' without method
    When onRequest is called
    Then returns MockSDKRequest builder with path only and no local method default
    */
    it('should omit method when not supplied', () => {
      const request = sdk.onRequest('/test');

      expect(request.conditions).toEqual({ path: '/test' });
    });
  });

  describe('setExample', () => {
    /*
    Scenario: Setting mock example successfully
    Given valid request conditions and response data
    When setExample is called
    Then sends mapped request to the server and returns example ID
    */
    it('should send example to the server and return ID', async () => {
      fetchHarness.reply('POST', '/_mock/examples', { success: true, id: 'example-123' });

      const result = await sdk.setExample(
        { path: '/test', method: 'GET' },
        { code: 201, body: { ok: true } }
      );

      const call = fetchHarness.requireCall();
      expect(call).toMatchObject({
        method: 'POST',
        path: '/_mock/examples',
        body: {
          path: '/test',
          method: 'GET',
          response: { code: 201, body: { ok: true } },
        },
      });
      expect(result).toBe('example-123');
    });

    /*
    Scenario: Setting mock example without code defaults to 200
    Given request conditions and response data without a code
    When setExample is called
    Then sends code 200 in the response payload
    */
    it('should send default code 200 when code omitted', async () => {
      fetchHarness.reply('POST', '/_mock/examples', { success: true, id: 'example-123' });

      await sdk.setExample({ path: '/test' }, { body: { ok: true } });

      expect(fetchHarness.requireCall().body).toMatchObject({
        response: { code: 200, body: { ok: true } },
      });
    });

    /*
    Scenario: Forwarding TTL in numeric seconds and duration-string form
    Given response data with a numeric or string ttl
    When setExample is called
    Then sends the resolved ttl in seconds
    */
    it.each<[number | string]>([[60], ['1m']])('should forward ttl %s as seconds', async (ttl) => {
      fetchHarness.reply('POST', '/_mock/examples', { success: true, id: 'example-123' });

      await sdk.setExample({ path: '/test' }, { code: 200, ttl });

      expect(fetchHarness.requireCall().body).toMatchObject({ ttl: 60 });
    });

    /*
    Scenario: Rejecting invalid ttl values
    Given request conditions and response data with negative or non-integer ttl
    When setExample is called
    Then throws a validation error without calling the server
    */
    it.each<[number]>([[-1], [1.5]])('should throw error for invalid ttl %s', async (ttl) => {
      const error = await captureRejection(() =>
        sdk.setExample({ path: '/test' }, { code: 200, ttl })
      );

      expect(error).toBeInstanceOf(OASMockValidationError);
      expect((error as Error).message).toMatch(/Invalid duration|ttl must/);
      expect(fetchHarness.calls).toHaveLength(0);
    });

    /*
    Scenario: Wrapping failed example creation responses
    Given server responses with explicit failure, missing message, or malformed IDs
    When setExample is called
    Then it rejects with an OASMockApiError carrying the server response details
    */
    it.each<[string, unknown, string]>([
      [
        'server failure message',
        { success: false, message: 'Validation failed' },
        'Failed to set example: Validation failed',
      ],
      ['failure without message', { success: false }, 'Failed to set example: Unknown error'],
      ['success without ID', { success: true }, 'Example created but no ID returned'],
      ['success with blank ID', { success: true, id: '   ' }, 'Example created but no ID returned'],
      ['success with numeric ID', { success: true, id: 42 }, 'Example created but no ID returned'],
    ])('should reject %s', async (_name, response, message) => {
      fetchHarness.reply('POST', '/_mock/examples', response);

      const error = await captureRejection(() => sdk.setExample({ path: '/test' }, { code: 200 }));

      expect(error).toBeInstanceOf(OASMockApiError);
      expect(error).toMatchObject({ message, details: response });
      expect(sdk.exampleIds.size).toBe(0);
    });
  });

  describe('getRequestList', () => {
    /*
    Scenario: Retrieving filtered request history
    Given filter options with path and limit
    When getRequestList is called
    Then sends filter query to the server and returns mapped items
    */
    it('should fetch request history with filters', async () => {
      fetchHarness.reply('GET', '/_mock/requests', {
        data: [{ ts: 1234567890, url: '/test', method: 'GET', headers: {} }],
      });

      const result = await sdk.getRequestList({ path: '/test', limit: 10 });

      const call = fetchHarness.requireCall();
      expect(call.method).toBe('GET');
      expect(call.path).toBe('/_mock/requests');
      expect(Object.fromEntries(call.query)).toEqual({ path: '/test', limit: '10' });
      expect(result).toEqual([{ ts: 1234567890, url: '/test', method: 'GET', headers: {} }]);
    });

    /*
    Scenario: Converting relative time filters to absolute timestamps
    Given filter options with relative time strings since '-10s' and till '+1h'
    When getRequestList is called
    Then converts relative times to absolute timestamps time_from and time_till
    */
    it('should convert since/till to time_from/time_till', async () => {
      await sdk.getRequestList({ since: '-10s', till: '+1h' });

      const query = fetchHarness.requireCall().query;
      expect(query.get('time_from')).toMatch(/^\d+$/);
      expect(query.get('time_till')).toMatch(/^\d+$/);
      expect(Number(query.get('time_from'))).toBeLessThan(Number(query.get('time_till')));
    });

    /*
    Scenario: Retrieving request history with empty responses
    Given the server returns an empty data list or omits the data field
    When getRequestList is called
    Then getRequestList returns an empty array
    */
    it.each<[string, unknown]>([
      ['empty list', { data: [] }],
      ['missing data field', {}],
    ])('should return an empty array for %s', async (_name, response) => {
      fetchHarness.reply('GET', '/_mock/requests', response);

      await expect(sdk.getRequestList({ path: '/test' })).resolves.toEqual([]);
    });

    /*
    Scenario: Mapping sparse history items without inventing fields
    Given a history item with only a URL and another empty item
    When getRequestList is called
    Then only fields present on each generated item are included
    */
    it('should not invent omitted history fields', async () => {
      fetchHarness.reply('GET', '/_mock/requests', { data: [{ url: '/only-url' }, {}] });

      const result = await sdk.getRequestList();

      expect(result).toEqual([{ url: '/only-url' }, {}]);
      expect(result[1]).toEqual({});
    });

    /*
    Scenario: Preserving a server null body in history items
    Given a history item with an explicit null body
    When getRequestList is called
    Then the body field is preserved as null
    */
    it('should preserve null history body', async () => {
      fetchHarness.reply('GET', '/_mock/requests', {
        data: [{ url: '/ping', method: 'GET', body: null }],
      });

      const result = await sdk.getRequestList();

      expect(result).toEqual([{ url: '/ping', method: 'GET', body: null }]);
    });

    /*
    Scenario: Rejecting malformed history metadata
    Given history items with invalid typed fields or invalid method, protocol, or direction values
    When getRequestList is called
    Then it throws an OASMockApiError carrying the malformed item as details
    */
    it.each<[string, Record<string, unknown>, string]>([
      ['method', { method: 'BAD' }, 'Invalid request history method: BAD'],
      ['seq', { seq: '1' }, 'Invalid request history seq: expected a finite integer'],
      ['url', { url: 42 }, 'Invalid request history url: expected a string'],
      [
        'headers',
        { headers: { accept: ['application/json', 1] } },
        'Invalid request history headers: expected an object of string or string-array values',
      ],
    ])('should reject malformed history %s', async (_field, item, message) => {
      fetchHarness.reply('GET', '/_mock/requests', { data: [item] });

      const error = await captureRejection(() => sdk.getRequestList());

      expect(error).toBeInstanceOf(OASMockApiError);
      expect(error).toMatchObject({ message, details: item });
    });
  });

  describe('getLastRequest', () => {
    /*
    Scenario: Retrieving most recent matching request
    Given filter options with path
    When getLastRequest is called
    Then queries with limit 1 and returns first item if present
    */
    it('should return first item from filtered history', async () => {
      const mockItem = { ts: 1234567890, url: '/test', method: 'GET', headers: {} };
      fetchHarness.reply('GET', '/_mock/requests', { data: [mockItem, {}] });

      const result = await sdk.getLastRequest({ path: '/test' });

      const call = fetchHarness.requireCall();
      expect(Object.fromEntries(call.query)).toEqual({
        path: '/test',
        order: 'desc',
        limit: '1',
      });
      expect(result).toEqual(mockItem);
    });

    /*
    Scenario: Retrieving most recent request when none exist
    Given filter options
    When no requests match the filter
    Then getLastRequest returns undefined
    */
    it('should return undefined when no requests', async () => {
      fetchHarness.reply('GET', '/_mock/requests', { data: [] });

      const result = await sdk.getLastRequest({ path: '/test' });

      expect(result).toBeUndefined();
    });

    /*
    Scenario: Ignoring a caller-supplied offset
    Given filter options including an offset, order, and limit
    When getLastRequest is called
    Then offset is omitted and the query still orders descending with limit 1
    */
    it('should ignore offset while still ordering descending with limit 1', async () => {
      const mockItem = { ts: 1234567890, url: '/test', method: 'GET', headers: {} };
      fetchHarness.reply('GET', '/_mock/requests', { data: [mockItem] });

      const result = await sdk.getLastRequest({
        path: '/test',
        offset: 5,
        order: 'asc',
        limit: 10,
      });

      expect(Object.fromEntries(fetchHarness.requireCall().query)).toEqual({
        path: '/test',
        order: 'desc',
        limit: '1',
      });
      expect(result).toEqual(mockItem);
    });
  });

  describe('action success response semantics', () => {
    interface IActionCase {
      readonly label: string;
      readonly method: string;
      readonly path: string;
      readonly invoke: (target: MockSDK) => Promise<unknown>;
      readonly successValue: unknown;
      readonly failureMessage: string;
    }

    const actionCases: readonly IActionCase[] = [
      {
        label: 'state.set',
        method: 'POST',
        path: '/_mock/state//v1',
        invoke: (target) => target.state.set({ a: 1 }, '/v1'),
        successValue: undefined,
        failureMessage: 'Failed to set state',
      },
      {
        label: 'state.clearNamespace',
        method: 'DELETE',
        path: '/_mock/state//v1',
        invoke: (target) => target.state.clearNamespace('/v1'),
        successValue: undefined,
        failureMessage: 'Failed to clear state namespace: /v1',
      },
      {
        label: 'state.clearAll',
        method: 'DELETE',
        path: '/_mock/state',
        invoke: (target) => target.state.clearAll(),
        successValue: undefined,
        failureMessage: 'Failed to clear all state',
      },
      {
        label: 'fireEvent',
        method: 'POST',
        path: '/_mock/events',
        invoke: (target) => target.fireEvent('user.created'),
        successValue: undefined,
        failureMessage: 'Failed to fire event',
      },
      {
        label: 'pushToChannel',
        method: 'POST',
        path: '/_mock/async/messages',
        invoke: (target) => target.pushToChannel('/ch', { payload: {} }),
        successValue: undefined,
        failureMessage: 'Failed to push message',
      },
      {
        label: 'disconnectConsumer',
        method: 'DELETE',
        path: '/_mock/async/consumers/conn-1',
        invoke: (target) => target.disconnectConsumer('conn-1'),
        successValue: undefined,
        failureMessage: 'Failed to disconnect consumer: conn-1',
      },
      {
        label: 'setExample',
        method: 'POST',
        path: '/_mock/examples',
        invoke: (target) => target.setExample({ path: '/test' }, { code: 200 }),
        successValue: 'ex-1',
        failureMessage: 'Failed to set example: Unknown error',
      },
      {
        label: 'addAsyncExample',
        method: 'POST',
        path: '/_mock/examples',
        invoke: (target) => target.addAsyncExample({ channel: '/ch', payload: {} }),
        successValue: 'ex-1',
        failureMessage: 'Failed to set example: Unknown error',
      },
    ];

    const responseCases: ReadonlyArray<readonly [string, unknown, boolean]> = [
      ['success true', { success: true, id: 'ex-1' }, true],
      ['success false', { success: false }, false],
      ['success omitted', { id: 'ex-1' }, true],
      ['missing response', null, false],
      ['primitive response', 'oops', false],
    ];

    const matrix = actionCases.flatMap((action) =>
      responseCases.map(([responseLabel, body, succeeds]) => ({
        name: `${action.label} with ${responseLabel}`,
        action,
        body,
        succeeds,
      }))
    );

    /*
    Scenario: Evaluating action success responses across facade methods
    Given the server returns success, failure, omitted success, or malformed responses
    When each action facade method is called
    Then only explicit failure or a malformed response rejects
    */
    it.each(matrix)('should handle $name', async ({ action, body, succeeds }) => {
      fetchHarness.reply(action.method, action.path, body);

      if (succeeds) {
        await expect(action.invoke(sdk)).resolves.toBe(action.successValue);
      } else {
        const error = await captureRejection(() => action.invoke(sdk));
        expect(error).toBeInstanceOf(OASMockApiError);
        expect(error).toMatchObject({ message: action.failureMessage, details: body });
      }
      expect(fetchHarness.calls).toHaveLength(1);
    });
  });

  describe('deleteExample', () => {
    /*
    Scenario: Deleting an example with a successful or already-absent status
    Given tracked examples and server delete statuses 200 or 404
    When deleteExample is called
    Then it sends DELETE and untracks the ID
    */
    it.each([200, 404])('should treat status %s as successful deletion', async (status) => {
      sdk.exampleIds.add('example-1');
      fetchHarness.reply(
        'DELETE',
        '/_mock/examples/example-1',
        status === 404 ? { error: 'not found' } : { success: true },
        status
      );

      await sdk.deleteExample('example-1');

      const call = fetchHarness.requireCall();
      expect(call.method).toBe('DELETE');
      expect(call.path).toBe('/_mock/examples/example-1');
      expect(sdk.exampleIds.has('example-1')).toBe(false);
    });

    /*
    Scenario: Rejecting failed deletions with typed API errors
    Given server failure statuses or transport failures
    When deleteExample is called
    Then it rejects with an OASMockApiError carrying the ID and keeps the ID tracked
    */
    it.each<
      [
        string,
        () => Response | Promise<Response>,
        { message: string; status?: number; details?: unknown; cause?: unknown },
      ]
    >([
      [
        'server failure status',
        () => jsonResponse({ error: 'bad request' }, 400),
        {
          message: 'Failed to delete example: example-1 (status 400)',
          status: 400,
          details: { error: 'bad request' },
          cause: { error: 'bad request' },
        },
      ],
      [
        'transport rejection',
        () => Promise.reject(new Error('offline')),
        {
          message: 'Failed to delete example: example-1: offline',
          cause: new Error('offline'),
        },
      ],
      [
        'unknown status with no reason',
        () => Promise.reject({ status: 'unavailable' }),
        {
          message: 'Failed to delete example: example-1 (status unknown)',
          status: undefined,
          details: { status: 'unavailable' },
          cause: { status: 'unavailable' },
        },
      ],
    ])('should fail on %s', async (_name, reply, expected) => {
      sdk.exampleIds.add('example-1');
      fetchHarness.on('DELETE', '/_mock/examples/example-1', reply);

      const failure = await captureRejection(() => sdk.deleteExample('example-1'));

      expect(failure).toBeInstanceOf(OASMockApiError);
      expect(failure).toMatchObject({ ...expected, exampleId: 'example-1' });
      expect(sdk.exampleIds.has('example-1')).toBe(true);
    });

    /*
    Scenario: Deleting mock example without ID
    Given an empty example ID
    When deleteExample is called
    Then throws a validation error without calling the server
    */
    it('should throw when exampleId is empty', async () => {
      const failure = await captureRejection(() => sdk.deleteExample(''));

      expect(failure).toBeInstanceOf(OASMockValidationError);
      expect(failure).toMatchObject({ message: 'Example ID is required' });
      expect(fetchHarness.calls).toHaveLength(0);
    });
  });

  describe('addAsyncExample', () => {
    /*
    Scenario: Normalizing async duration strings and reply drop
    Given an async reply request with duration strings and a drop kind
    When addAsyncExample is called
    Then the wire payload receives resolved milliseconds, seconds, and the drop
    */
    it('should normalize async duration strings and reply drop', async () => {
      fetchHarness.reply('POST', '/_mock/examples', { success: true, id: 'async-1' });

      await sdk.addAsyncExample({
        channel: '/ch',
        protocol: 'ws',
        conditions: { '{$request.body.id}': '1' },
        delay: '250ms',
        ttl: '1m',
        drop: 'reset',
        payload: { ok: true },
      });

      expect(fetchHarness.requireCall().body).toEqual({
        channel: '/ch',
        protocol: 'ws',
        conditions: { '{$request.body.id}': '1' },
        delay: 250,
        ttl: 60,
        drop: 'reset',
        response: { code: 200, body: { ok: true } },
      });
    });

    /*
    Scenario: Mapping async response options onto the wire payload
    Given an async request with code, array headers, once, validate, and payload
    When addAsyncExample is called
    Then the wire payload receives the response code, joined headers, flags, and body
    */
    it('should map response code, headers, and flags onto the wire payload', async () => {
      fetchHarness.reply('POST', '/_mock/examples', { success: true, id: 'async-2' });

      await sdk.addAsyncExample({
        channel: '/ch',
        protocol: 'http',
        conditions: { '{$request.body.id}': '1' },
        code: 201,
        headers: { 'x-reply': ['a', 'b'] },
        once: true,
        validate: false,
        payload: { ok: true },
      });

      expect(fetchHarness.requireCall().body).toEqual({
        channel: '/ch',
        protocol: 'http',
        conditions: { '{$request.body.id}': '1' },
        once: true,
        validate: false,
        response: {
          code: 201,
          headers: { 'x-reply': 'a, b' },
          body: { ok: true },
        },
      });
    });

    /*
    Scenario: Omitting the client-side kind discriminator from async wire payloads
    Given addAsyncExample params with an explicit event kind and event conditions
    When addAsyncExample is called
    Then the wire payload is mapped without kind
    */
    it('should omit kind from the wire payload', async () => {
      fetchHarness.reply('POST', '/_mock/examples', { success: true, id: 'async-1' });

      await sdk.addAsyncExample({
        channel: '/ch',
        protocol: 'ws',
        kind: 'event',
        conditions: { '{$event.name}': 'user.created' },
        payload: { ok: true },
      });

      const body = fetchHarness.requireCall().body;
      expect(body).toEqual({
        channel: '/ch',
        protocol: 'ws',
        conditions: { '{$event.name}': 'user.created' },
        response: { code: 200, body: { ok: true } },
      });
      expect(body).not.toHaveProperty('kind');
    });

    /*
    Scenario: Rejecting invalid async example inputs
    Given invalid durations, intervals, drop usage, conditions, or params
    When addAsyncExample is called
    Then it throws OASMockValidationError before contacting the server
    */
    it.each<[string, unknown, RegExp | string | undefined]>([
      ['invalid delay', { channel: '/ch', delay: -1, payload: {} }, /Invalid (delay|duration)/],
      ['invalid ttl', { channel: '/ch', ttl: '500ms', payload: {} }, /ttl must|Invalid duration/],
      ['invalid interval', { channel: '/ch', interval: 0, payload: {} }, 'Invalid interval'],
      [
        'conditions on interval',
        {
          channel: '/ch',
          interval: 1000,
          conditions: { '{$event.name}': 'user.created' },
          payload: {},
        },
        'Interval examples are single-trigger and cannot have conditions',
      ],
      ['invalid drop kind', { channel: '/ch', drop: 'invalid', payload: {} }, 'Invalid drop kind'],
      [
        'drop on emission',
        { channel: '/ch', interval: 1000, drop: 'reset', payload: {} },
        'drop is valid only for reply/response examples',
      ],
      [
        'mixed event and reply contexts',
        {
          channel: '/ch',
          conditions: { '{$event.name}': 'user.created', '{$request.body.id}': '1' },
          payload: {},
        },
        'Event examples cannot mix reply contexts',
      ],
      [
        'connection conditions on HTTP',
        {
          channel: '/ch',
          protocol: 'http',
          conditions: { '{$request.body.id}': '1', '{$connection.id}': 'conn-1' },
          payload: {},
        },
        'Connection conditions ({$connection.*}) are not supported on HTTP targets',
      ],
      [
        'invalid event identity value',
        { channel: '/ch', conditions: { '{$event.name}': 123 }, payload: {} },
        'Event identity condition {$event.name} must be a non-empty literal string',
      ],
      [
        'literal-only reply conditions',
        { channel: '/ch', conditions: { static: 'value' }, payload: {} },
        'Reply conditions must reference a reply context',
      ],
      [
        'templated event identity',
        {
          channel: '/ch',
          conditions: { '{$event.name}': 'order-{$state.tenant}' },
          payload: {},
        },
        'Event name must be a literal string without {$...} templates',
      ],
      ['null params', null, undefined],
      ['empty channel', { channel: '', payload: {} }, undefined],
      ['invalid protocol', { channel: '/ch', protocol: 'ftp', payload: {} }, undefined],
      ['code above range', { channel: '/ch', code: 600, payload: {} }, undefined],
      ['fractional code', { channel: '/ch', code: 200.5, payload: {} }, undefined],
      ['non-boolean once', { channel: '/ch', once: 'yes', payload: {} }, undefined],
      [
        'array condition value',
        { channel: '/ch', conditions: { '{$request.body.id}': ['1'] }, payload: {} },
        undefined,
      ],
      [
        'non-string header value',
        { channel: '/ch', headers: { 'x-a': 1 }, payload: {} },
        undefined,
      ],
      [
        'unknown top-level key',
        { channel: '/ch', payload: {}, typo: undefined },
        /Unknown async example request key/,
      ],
    ])('should reject %s', async (_name, params, expectedMessage) => {
      const error = await captureRejection(() =>
        sdk.addAsyncExample(params as IAsyncExampleRequest)
      );

      expect(error).toBeInstanceOf(OASMockValidationError);
      if (expectedMessage !== undefined) {
        expect((error as Error).message).toMatch(expectedMessage);
      }
      expect(fetchHarness.calls).toHaveLength(0);
    });
  });

  describe('exampleIds', () => {
    /*
    Scenario: Tracking IDs created through both example creation methods
    Given successful sync and async example creation
    When creation resolves
    Then the returned ID is added to the client ledger
    */
    it.each<[string, (target: MockSDK) => Promise<string>, string]>([
      ['setExample', (target) => target.setExample({ path: '/test' }, { code: 200 }), 'example-1'],
      [
        'addAsyncExample',
        (target) => target.addAsyncExample({ channel: '/ch', payload: { ok: true } }),
        'async-1',
      ],
    ])('should track IDs created through %s', async (_name, create, id) => {
      fetchHarness.reply('POST', '/_mock/examples', { success: true, id });

      await expect(create(sdk)).resolves.toBe(id);

      expect(sdk.exampleIds.has(id)).toBe(true);
      expect(sdk.exampleIds.size).toBe(1);
      expect([...sdk.exampleIds]).toEqual([id]);
    });

    /*
    Scenario: Disabling automatic tracking
    Given an SDK constructed with trackExamples false
    When sync or async examples are created
    Then the ledger is not touched
    */
    it.each<[string, (target: MockSDK) => Promise<string>, string]>([
      ['setExample', (target) => target.setExample({ path: '/test' }, { code: 200 }), 'example-1'],
      [
        'addAsyncExample',
        (target) => target.addAsyncExample({ channel: '/ch', payload: { ok: true } }),
        'async-1',
      ],
    ])('should not track %s when disabled', async (_name, create, id) => {
      const target = new MockSDK(BASE_URL, {
        fetch: fetchHarness.fetch,
        trackExamples: false,
      });
      fetchHarness.reply('POST', '/_mock/examples', { success: true, id });

      await expect(create(target)).resolves.toBe(id);

      expect(target.exampleIds.size).toBe(0);
      expect(target.exampleIds.has(id)).toBe(false);
    });

    /*
    Scenario: Not tracking a failed creation
    Given a failing example creation
    When setExample rejects
    Then no ID is added to the ledger
    */
    it('should not track failed creations', async () => {
      fetchHarness.reply('POST', '/_mock/examples', { success: false, message: 'fail' });

      await expect(sdk.setExample({ path: '/test' }, { code: 200 })).rejects.toThrow();

      expect(sdk.exampleIds.size).toBe(0);
    });

    /*
    Scenario: Mutating and iterating the public client ledger locally
    Given an SDK ledger
    When IDs are added, removed, and reset through the public facade
    Then the operations work without contacting the server
    */
    it('should support local ledger operations without HTTP calls', () => {
      const ledger = sdk.exampleIds;

      ledger.add('a').add('b');

      expect(ledger.size).toBe(2);
      expect(ledger.has('a')).toBe(true);
      expect([...ledger]).toEqual(['a', 'b']);

      expect(ledger.remove('a')).toBe(true);
      expect(ledger.remove('missing')).toBe(false);
      expect(ledger.has('a')).toBe(false);

      ledger.reset();

      expect(ledger.size).toBe(0);
      expect(fetchHarness.calls).toHaveLength(0);
    });
  });

  describe('createScope', () => {
    /*
    Scenario: Sharing the transport while isolating ledgers
    Given a parent SDK
    When a scope is created and both create examples
    Then both use the shared transport and each client has its own ledger
    */
    it('should share the transport and isolate ledgers', async () => {
      let counter = 0;
      fetchHarness.on('POST', '/_mock/examples', () => {
        counter += 1;
        return jsonResponse({ success: true, id: `ex-${counter}` });
      });
      const scope = sdk.createScope();

      await sdk.setExample({ path: '/test' }, { code: 200 });
      await scope.setExample({ path: '/test' }, { code: 200 });

      expect(fetchHarness.callsFor('POST', '/_mock/examples')).toHaveLength(2);
      expect(sdk.exampleIds.has('ex-1')).toBe(true);
      expect(sdk.exampleIds.has('ex-2')).toBe(false);
      expect(scope.exampleIds.has('ex-2')).toBe(true);
      expect(scope.exampleIds.has('ex-1')).toBe(false);
    });

    /*
    Scenario: Inheriting and overriding trackExamples
    Given a parent with tracking disabled
    When a scope overrides tracking on
    Then only the scope tracks created IDs
    */
    it('should inherit and override trackExamples', async () => {
      const parent = new MockSDK(BASE_URL, {
        fetch: fetchHarness.fetch,
        trackExamples: false,
      });
      const trackedScope = parent.createScope({ trackExamples: true });
      fetchHarness.reply('POST', '/_mock/examples', { success: true, id: 'example-1' });

      await parent.setExample({ path: '/test' }, { code: 200 });
      await trackedScope.setExample({ path: '/test' }, { code: 200 });

      expect(parent.exampleIds.size).toBe(0);
      expect(trackedScope.exampleIds.has('example-1')).toBe(true);
    });

    /*
    Scenario: Inheriting the WebSocket factory
    Given a parent SDK with a custom wsFactory
    When the scope subscribes to the management stream
    Then the scope opens its stream through the inherited factory
    */
    it('should inherit the WebSocket factory', () => {
      const scope = sdk.createScope();

      const off = scope.onType('push', () => {});

      const socket = wsHarness.requireSocket();
      expect(wsHarness.wsFactory).toHaveBeenCalledWith(
        'ws://localhost:19191/_mock/stream?types=push'
      );
      expect(socket.url).toBe('ws://localhost:19191/_mock/stream?types=push');
      off();
      expect(socket.closed).toBe(true);
    });

    /*
    Scenario: Using the consumer facade on a scope
    Given a created scope
    When asyncConsumers.getList is called
    Then the shared transport is used
    */
    it('should expose the asyncConsumers facade on scopes', async () => {
      const scope = sdk.createScope();

      await expect(scope.asyncConsumers.getList()).resolves.toEqual([]);

      expect(fetchHarness.requireCall()).toMatchObject({
        method: 'GET',
        path: '/_mock/async/consumers',
      });
    });

    /*
    Scenario: Creating a base scope from a subclass
    Given a MockSDK subclass with extra behavior
    When createScope is called
    Then the scope is a base MockSDK over the shared transport
    */
    it('should create a base scope from a subclass', async () => {
      class CustomMockSDK extends MockSDK {
        custom(): string {
          return 'custom';
        }
      }

      const parent = new CustomMockSDK(BASE_URL, { fetch: fetchHarness.fetch });
      const scope = parent.createScope();

      expect(scope).toBeInstanceOf(MockSDK);
      expect(scope).not.toBeInstanceOf(CustomMockSDK);
      await scope.getRequestList();
      expect(fetchHarness.calls).toHaveLength(1);
    });

    /*
    Scenario: Creating a typed scope from a subclass override
    Given a subclass overriding createScopeInstance with buildScope
    When createScope is called
    Then the scope has the subclass type, shares transport, and isolates its ledger
    */
    it('should build a typed scope via buildScope', async () => {
      const parent = new ScopedCustomMockSDK(BASE_URL, {
        fetch: fetchHarness.fetch,
        wsFactory: wsHarness.wsFactory,
      });

      const scope = parent.createScope();

      expect(scope).toBeInstanceOf(ScopedCustomMockSDK);
      expect(scope.custom()).toBe('custom');
      expect(scope.exampleIds).not.toBe(parent.exampleIds);
      await scope.getRequestList();
      expect(fetchHarness.calls).toHaveLength(1);
    });

    /*
    Scenario: Constructing an unrelated client during a scope construction
    Given a subclass that creates another MockSDK before calling super
    When createScope builds the typed scope from inherited options
    Then the unrelated client keeps its own factory and the scope inherits the parent factory
    */
    it('should isolate nested constructions from the scope context', () => {
      const unrelatedWs = new WsHarness();
      class ReentrantScopedMockSDK extends MockSDK {
        readonly unrelated: MockSDK;

        constructor(baseUrl: string, options?: IMockSDKOptions) {
          const unrelated = new MockSDK(baseUrl, {
            fetch: fetchHarness.fetch,
            wsFactory: unrelatedWs.wsFactory,
          });
          super(baseUrl, options);
          this.unrelated = unrelated;
        }

        protected override createScopeInstance(options?: IMockSDKOptions): ReentrantScopedMockSDK {
          return this.buildScope(ReentrantScopedMockSDK, options);
        }
      }

      const parent = new ReentrantScopedMockSDK('https://example.com', {
        wsFactory: wsHarness.wsFactory,
        fetch: fetchHarness.fetch,
      });
      const scope = parent.createScope() as ReentrantScopedMockSDK;

      const offScope = scope.on('push', () => {});
      const offUnrelated = scope.unrelated.on('push', () => {});

      expect(wsHarness.requireSocket().url).toBe('wss://example.com/_mock/stream?types=push');
      expect(unrelatedWs.requireSocket().url).toBe('wss://example.com/_mock/stream?types=push');
      offScope();
      offUnrelated();
    });

    /*
    Scenario: Giving a scope its own fetch implementation
    Given a parent SDK with a custom fetch
    When a scope is created with a different fetch
    Then the parent and scope route HTTP calls through their respective fetches
    */
    it('should create a new HTTP client when a scope supplies a different fetch', async () => {
      const scopeFetch = new FetchHarness();
      const parent = new MockSDK(BASE_URL, { fetch: fetchHarness.fetch });

      const scope = parent.createScope({ fetch: scopeFetch.fetch });
      await parent.getRequestList();
      await scope.getRequestList();

      expect(fetchHarness.calls).toHaveLength(1);
      expect(scopeFetch.calls).toHaveLength(1);
    });

    /*
    Scenario: Disabling an inherited fetch with an explicit undefined
    Given a parent SDK with a custom fetch and a stubbed global fetch
    When a scope is created with fetch explicitly undefined
    Then the scope falls back to the global fetch
    */
    it('should disable an inherited fetch when scope passes undefined explicitly', async () => {
      const globalFetch = new FetchHarness();
      vi.stubGlobal('fetch', globalFetch.fetch);
      const parent = new MockSDK(BASE_URL, { fetch: fetchHarness.fetch });

      const scope = parent.createScope({ fetch: undefined });
      await scope.getRequestList();

      expect(globalFetch.calls).toHaveLength(1);
      expect(fetchHarness.calls).toHaveLength(0);
    });

    /*
    Scenario: Sharing the parent transport when both fetches are undefined
    Given a parent SDK without a custom fetch and a stubbed global fetch
    When a scope explicitly supplies an undefined fetch
    Then both clients use the global fetch transport
    */
    it('should share the parent client when both fetches are undefined', async () => {
      const globalFetch = new FetchHarness();
      vi.stubGlobal('fetch', globalFetch.fetch);
      const parent = new MockSDK(BASE_URL);

      const scope = parent.createScope({ fetch: undefined });
      await parent.getRequestList();
      await scope.getRequestList();

      expect(globalFetch.calls).toHaveLength(2);
    });

    /*
    Scenario: Creating a scope with null options
    Given null passed as scope options from JavaScript
    When createScope is called
    Then no raw TypeError is thrown and the scope inherits transport and ledger isolation
    */
    it('should safely ignore null scope options', async () => {
      fetchHarness.reply('POST', '/_mock/examples', { success: true, id: 'scoped-1' });

      const scope = sdk.createScope(null as unknown as IMockSDKOptions);
      await scope.setExample({ path: '/test' }, { code: 200 });

      expect(scope.exampleIds.has('scoped-1')).toBe(true);
      expect(sdk.exampleIds.has('scoped-1')).toBe(false);
      expect(fetchHarness.calls).toHaveLength(1);
    });

    /*
    Scenario: Rejecting malformed scope options
    Given non-object options, unknown keys, or wrong field types for a scope
    When createScope is called
    Then it throws OASMockValidationError before deriving a new client
    */
    it.each<[string, unknown]>([
      ['number options', 123],
      ['array options', []],
      ['unknown key', { typo: true }],
      ['unknown key with undefined value', { trackExamples: undefined, typo: undefined }],
      ['fetch number', { fetch: 123 }],
      ['wsFactory string', { wsFactory: 'x' }],
      ['trackExamples string', { trackExamples: 'false' }],
      ['onStreamError number', { onStreamError: 123 }],
      ['onStreamDebug boolean', { onStreamDebug: true }],
    ])('should reject %s', (_name, options) => {
      const error = captureError(() => sdk.createScope(options as IMockSDKOptions));

      expect(error).toBeInstanceOf(OASMockValidationError);
      expect(fetchHarness.calls).toHaveLength(0);
    });
  });

  describe('clearExamples', () => {
    /*
    Scenario: Clearing every tracked example
    Given two tracked IDs
    When clearExamples runs
    Then both are deleted and the ledger is emptied
    */
    it('should delete all tracked examples and clear the ledger', async () => {
      sdk.exampleIds.add('a').add('b');

      const result = await sdk.clearExamples();

      expect(fetchHarness.callsFor('DELETE')).toHaveLength(2);
      expect(fetchHarness.callsFor('DELETE').map((call) => call.path)).toEqual([
        '/_mock/examples/a',
        '/_mock/examples/b',
      ]);
      expect(result).toEqual({ deleted: ['a', 'b'] });
      expect(sdk.exampleIds.size).toBe(0);
    });

    /*
    Scenario: Keeping failed IDs tracked
    Given one tracked ID whose delete rejects
    When clearExamples runs
    Then it rejects with an ID-bearing error and the ID stays in the ledger
    */
    it('should reject on failure and keep the failed ID tracked', async () => {
      sdk.exampleIds.add('bad');
      const error = new Error('network');
      fetchHarness.on('DELETE', '/_mock/examples/bad', () => Promise.reject(error));

      const reason = await captureRejection(() => sdk.clearExamples());
      const [failure] = (reason as AggregateError).errors;

      expect(reason).toBeInstanceOf(AggregateError);
      expect(failure).toBeInstanceOf(OASMockApiError);
      expect(failure).toMatchObject({
        message: 'Failed to delete example: bad: network',
        cause: error,
        exampleId: 'bad',
      });
      expect(sdk.exampleIds.has('bad')).toBe(true);
    });

    /*
    Scenario: Retrying a previously failed ID
    Given a cleanup that failed once
    When clearExamples runs again after the server recovers
    Then the still-tracked ID is deleted and the ledger is emptied
    */
    it('should retry an ID that failed a previous cleanup', async () => {
      sdk.exampleIds.add('flaky');
      let attempts = 0;
      fetchHarness.on('DELETE', '/_mock/examples/flaky', () => {
        attempts += 1;
        if (attempts === 1) {
          return Promise.reject(new Error('network'));
        }
        return jsonResponse({ success: true });
      });

      await expect(sdk.clearExamples()).rejects.toBeInstanceOf(AggregateError);
      expect(sdk.exampleIds.has('flaky')).toBe(true);

      const result = await sdk.clearExamples();

      expect(result).toEqual({ deleted: ['flaky'] });
      expect(sdk.exampleIds.has('flaky')).toBe(false);
    });

    /*
    Scenario: Clearing an empty ledger
    Given no tracked IDs
    When clearExamples runs
    Then no requests are made and the result is empty
    */
    it('should handle an empty ledger', async () => {
      const result = await sdk.clearExamples();

      expect(fetchHarness.calls).toHaveLength(0);
      expect(result).toEqual({ deleted: [] });
    });

    /*
    Scenario: Keeping IDs added while cleanup is in flight
    Given a cleanup awaiting a successful delete
    When a new ID is added before the delete settles
    Then the delete succeeds and the new ID is not part of the snapshot
    */
    it('should keep IDs added during cleanup', async () => {
      sdk.exampleIds.add('a');
      let resolveDelete = () => {};
      fetchHarness.on(
        'DELETE',
        '/_mock/examples/a',
        () =>
          new Promise<Response>((resolve) => {
            resolveDelete = () => resolve(jsonResponse({ success: true }));
          })
      );

      const cleanup = sdk.clearExamples();
      await vi.waitFor(() => expect(fetchHarness.calls).toHaveLength(1));
      sdk.exampleIds.add('late');
      resolveDelete();

      await expect(cleanup).resolves.toEqual({ deleted: ['a'] });
      expect(sdk.exampleIds.has('a')).toBe(false);
      expect(sdk.exampleIds.has('late')).toBe(true);
    });

    /*
    Scenario: Respecting the batch size limit
    Given three tracked IDs and a batchSize of two
    When clearExamples runs
    Then only two deletes are in flight before the next batch starts
    */
    it('should respect the batch size limit', async () => {
      sdk.exampleIds.add('a').add('b').add('c');
      const resolvers: Array<() => void> = [];
      for (const id of ['a', 'b', 'c']) {
        fetchHarness.on(
          'DELETE',
          `/_mock/examples/${id}`,
          () =>
            new Promise<Response>((resolve) => {
              resolvers.push(() => resolve(jsonResponse({ success: true })));
            })
        );
      }

      const cleanup = sdk.clearExamples({ batchSize: 2 });
      await vi.waitFor(() => expect(fetchHarness.calls).toHaveLength(2));
      expect(fetchHarness.calls).toHaveLength(2);

      resolvers[0]?.();
      resolvers[1]?.();
      await vi.waitFor(() => expect(fetchHarness.calls).toHaveLength(3));

      resolvers[2]?.();
      await expect(cleanup).resolves.toEqual({ deleted: ['a', 'b', 'c'] });
    });

    /*
    Scenario: Accepting the deprecated concurrency alias
    Given a tracked ID
    When clearExamples runs with only the deprecated concurrency option
    Then it deletes the tracked example
    */
    it('should accept the deprecated concurrency alias', async () => {
      sdk.exampleIds.add('a');

      await expect(sdk.clearExamples({ concurrency: 1 })).resolves.toEqual({ deleted: ['a'] });
      expect(sdk.exampleIds.has('a')).toBe(false);
    });

    /*
    Scenario: Timing out a hung delete
    Given a delete that never resolves
    When clearExamples runs with a short numeric or duration-string timeout
    Then the delete is aborted, cleanup rejects, and the ID stays tracked
    */
    it.each<[number | string]>([
      [10],
      ['10ms'],
    ])('should time out a hung delete with %s', async (timeout) => {
      sdk.exampleIds.add('hung');
      fetchHarness.on(
        'DELETE',
        '/_mock/examples/hung',
        (call) =>
          new Promise<Response>((_resolve, reject) => {
            call.signal.addEventListener('abort', () => reject(new Error('aborted')));
          })
      );

      const reason = await captureRejection(() => sdk.clearExamples({ timeout }));

      expect(reason).toBeInstanceOf(AggregateError);
      expect((reason as AggregateError).errors[0]).toBeInstanceOf(OASMockApiError);
      expect(((reason as AggregateError).errors[0] as Error).message).toBe(
        'Failed to delete example: hung (timed out after 10ms)'
      );
      expect(sdk.exampleIds.has('hung')).toBe(true);
    });

    /*
    Scenario: Keeping only failed IDs after mixed cleanup outcomes
    Given one deletable and one failing example
    When clearExamples runs
    Then it rejects, removes the deleted ID, and keeps the failed one
    */
    it('should reject mixed cleanup outcomes after all attempts', async () => {
      sdk.exampleIds.add('ok').add('bad');
      fetchHarness.on('DELETE', '/_mock/examples/ok', () => jsonResponse({ success: true }));
      fetchHarness.on('DELETE', '/_mock/examples/bad', () => Promise.reject(new Error('boom')));

      const reason = await captureRejection(() => sdk.clearExamples({ batchSize: 1 }));

      expect(reason).toBeInstanceOf(AggregateError);
      expect(((reason as AggregateError).errors[0] as Error).message).toBe(
        'Failed to delete example: bad: boom'
      );
      expect(fetchHarness.callsFor('DELETE')).toHaveLength(2);
      expect(sdk.exampleIds.has('ok')).toBe(false);
      expect(sdk.exampleIds.has('bad')).toBe(true);
    });

    /*
    Scenario: Normalizing a non-Error rejection reason
    Given a delete that rejects with a plain string
    When clearExamples runs
    Then the AggregateError carries an ID-bearing Error and the ID stays tracked
    */
    it('should normalize non-Error rejections', async () => {
      sdk.exampleIds.add('bad');
      fetchHarness.on('DELETE', '/_mock/examples/bad', () => Promise.reject('network down'));

      const reason = await captureRejection(() => sdk.clearExamples());
      const [failure] = (reason as AggregateError).errors;

      expect(failure).toBeInstanceOf(OASMockApiError);
      expect((failure as Error).message).toBe('Failed to delete example: bad: network down');
      expect((failure as Error).cause).toBe('network down');
      expect(sdk.exampleIds.has('bad')).toBe(true);
    });

    /*
    Scenario: Rejecting invalid cleanup options
    Given malformed or out-of-range cleanup options
    When clearExamples runs
    Then it rejects without issuing any delete and keeps the ledger intact
    */
    it.each<[string, unknown, string | RegExp]>([
      ['zero batchSize', { batchSize: 0 }, 'batchSize must be a positive integer'],
      [
        'both batchSize and concurrency',
        { batchSize: 2, concurrency: 2 },
        'batchSize and deprecated concurrency are aliases',
      ],
      ['malformed duration', { timeout: 'soon' }, 'Invalid duration: soon'],
      ['numeric timeout over max', { timeout: 2_147_483_648 }, 'timeout must not exceed'],
      [
        'unknown key with undefined',
        { timeout: 50, typo: undefined },
        /Unknown cleanup option key/,
      ],
      ['null options', null, 'Cleanup options must be an object'],
      ['array options', [], 'Cleanup options must be an object'],
    ])('should reject %s', async (_name, options, message) => {
      sdk.exampleIds.add('kept');

      const error = await captureRejection(() =>
        sdk.clearExamples(options as IClearExamplesOptions)
      );

      expect(error).toBeInstanceOf(OASMockValidationError);
      expect((error as Error).message).toMatch(message);
      expect(fetchHarness.calls).toHaveLength(0);
      expect(sdk.exampleIds.has('kept')).toBe(true);
    });

    /*
    Scenario: Accepting the maximum setTimeout-safe timeout
    Given numeric and duration-string timeouts equal to MAX_TIMER_MS
    When clearExamples runs
    Then the delete succeeds with the maximum timeout accepted
    */
    it.each<[number | string]>([
      [2_147_483_647],
      ['2147483647ms'],
    ])('should accept timeout %s', async (timeout) => {
      sdk.exampleIds.add('a');

      const result = await sdk.clearExamples({ timeout });

      expect(result).toEqual({ deleted: ['a'] });
    });
  });

  describe('runInScope', () => {
    /*
    Scenario: Running a successful scenario in a scope
    Given a scenario that tracks an example and opens a management stream
    When runInScope completes
    Then it returns the result, clears scoped examples, and closes scoped streams
    */
    it('should run the scenario, clear examples, close streams, and return the result', async () => {
      fetchHarness.reply('POST', '/_mock/examples', { success: true, id: 'scoped' });

      const result = await sdk.runInScope(async (scope) => {
        await scope.setExample({ path: '/test' }, { code: 200 });
        scope.onType('push', () => {});
        return 42;
      });

      expect(result).toBe(42);
      expect(fetchHarness.callsFor('DELETE').map((call) => call.path)).toEqual([
        '/_mock/examples/scoped',
      ]);
      expect(wsHarness.requireSocket().closed).toBe(true);
    });

    /*
    Scenario: Enabling example tracking inside a scenario scope
    Given a root SDK constructed with trackExamples false
    When runInScope creates an example through the scope
    Then only the scope tracks the ID and cleanup deletes it
    */
    it('should track and clean up scoped examples when the root disables tracking', async () => {
      const parent = new MockSDK(BASE_URL, {
        fetch: fetchHarness.fetch,
        trackExamples: false,
      });
      fetchHarness.reply('POST', '/_mock/examples', { success: true, id: 'scoped-1' });

      await parent.runInScope(async (scope) => {
        await scope.setExample({ path: '/test' }, { code: 200 });
        expect(scope.exampleIds.has('scoped-1')).toBe(true);
      });

      expect(parent.exampleIds.size).toBe(0);
      expect(fetchHarness.callsFor('DELETE').map((call) => call.path)).toEqual([
        '/_mock/examples/scoped-1',
      ]);
    });

    /*
    Scenario: Rethrowing a scenario error after cleanup
    Given a scenario that throws after tracking an example
    When runInScope runs
    Then cleanup still deletes the example and the original scenario error is rethrown
    */
    it('should rethrow the scenario error after running cleanup', async () => {
      const scenarioError = new Error('scenario failed');
      fetchHarness.reply('POST', '/_mock/examples', { success: true, id: 'tracked' });

      const outcome = await captureRejection(() =>
        sdk.runInScope(async (scope) => {
          await scope.setExample({ path: '/test' }, { code: 200 });
          throw scenarioError;
        })
      );

      expect(outcome).toBe(scenarioError);
      expect(fetchHarness.callsFor('DELETE').map((call) => call.path)).toEqual([
        '/_mock/examples/tracked',
      ]);
    });

    /*
    Scenario: Throwing a cleanup error when the scenario succeeds
    Given a cleanup delete failure and a scenario that opens a stream
    When runInScope runs
    Then the cleanup error is thrown and the scoped stream is still closed
    */
    it('should throw the cleanup error and still close streams', async () => {
      fetchHarness.reply('DELETE', '/_mock/examples/scoped', { error: 'failed' }, 500);

      const outcome = await captureRejection(() =>
        sdk.runInScope((scope) => {
          scope.exampleIds.add('scoped');
          scope.onType('push', () => {});
          return 'ok';
        })
      );

      expect(outcome).toBeInstanceOf(AggregateError);
      expect((outcome as AggregateError).errors[0]).toBeInstanceOf(OASMockApiError);
      expect(wsHarness.requireSocket().closed).toBe(true);
    });

    /*
    Scenario: Combining scenario and cleanup errors
    Given a scenario that throws and a scope cleanup deletion failure
    When runInScope runs
    Then it rejects with an AggregateError containing both errors
    */
    it('should throw an AggregateError containing scenario and cleanup errors', async () => {
      const scenarioError = new Error('scenario failed');
      fetchHarness.reply('DELETE', '/_mock/examples/scoped', { error: 'failed' }, 500);

      const outcome = await captureRejection(() =>
        sdk.runInScope((scope) => {
          scope.exampleIds.add('scoped');
          throw scenarioError;
        })
      );

      expect(outcome).toBeInstanceOf(AggregateError);
      expect((outcome as Error).message).toBe('runInScope failed: scenario and cleanup errors');
      expect((outcome as AggregateError).errors[0]).toBe(scenarioError);
      expect((outcome as AggregateError).errors[1]).toBeInstanceOf(AggregateError);
    });
  });

  describe('fireEvent', () => {
    /*
    Scenario: Firing global event by default
    Given an event name with payload
    When fireEvent is called without global
    Then sends global true request to the server
    */
    it('should default global to true', async () => {
      await sdk.fireEvent('user.created', { payload: { userId: '42' } });

      expect(fetchHarness.requireCall()).toMatchObject({
        method: 'POST',
        path: '/_mock/events',
        body: {
          name: 'user.created',
          payload: { userId: '42' },
          global: true,
        },
      });
    });

    /*
    Scenario: Firing event with explicit options
    Given an event name with payload, delay, and global
    When fireEvent is called with explicit options
    Then sends parsed delay milliseconds and explicit global
    */
    it('should honor explicit options and parse delay', async () => {
      await sdk.fireEvent('user.created', { payload: { n: 1 }, delay: '500ms', global: false });

      expect(fetchHarness.requireCall().body).toEqual({
        name: 'user.created',
        payload: { n: 1 },
        delay: 500,
        global: false,
      });
    });

    /*
    Scenario: Firing event without a name
    Given an empty event name
    When fireEvent is called
    Then throws without calling the server
    */
    it('should throw when name is empty', async () => {
      const error = await captureRejection(() => sdk.fireEvent(''));

      expect(error).toBeInstanceOf(OASMockValidationError);
      expect(error).toMatchObject({ message: 'Event name is required' });
      expect(fetchHarness.calls).toHaveLength(0);
    });

    /*
    Scenario: Firing event with a delivery delay beyond 24h
    Given a non-negative delay greater than 86400000 ms
    When fireEvent is called
    Then forwards the delay without the example delay bound
    */
    it('should accept delivery delays beyond 24h', async () => {
      await sdk.fireEvent('user.created', { delay: 86_400_001 });

      expect(fetchHarness.requireCall().body).toMatchObject({
        name: 'user.created',
        delay: 86_400_001,
        global: true,
      });
    });

    /*
    Scenario: Firing event that fails
    Given an event name
    When the server returns a failure
    Then fireEvent rejects with a fixed OASMockApiError message
    */
    it('should throw when fire fails', async () => {
      const response = { success: false, name: 'event-name-not-used' };
      fetchHarness.reply('POST', '/_mock/events', response);

      const failure = await captureRejection(() => sdk.fireEvent('boom'));

      expect(failure).toBeInstanceOf(OASMockApiError);
      expect(failure).toMatchObject({ message: 'Failed to fire event', details: response });
    });
  });

  describe('pushToChannel', () => {
    /*
    Scenario: Pushing broadcast message
    Given a channel and payload
    When pushToChannel is called
    Then sends channel and payload to the server
    */
    it('should push broadcast message', async () => {
      await sdk.pushToChannel('/schema/user/updates', { payload: { kind: 'ping' } });

      expect(fetchHarness.requireCall()).toMatchObject({
        method: 'POST',
        path: '/_mock/async/messages',
        body: {
          channel: '/schema/user/updates',
          payload: { kind: 'ping' },
        },
      });
    });

    /*
    Scenario: Pushing targeted message
    Given a channel, connection id, and payload
    When pushToChannel is called
    Then sends connectionId to the server
    */
    it('should push targeted message', async () => {
      await sdk.pushToChannel('/schema/user/updates', {
        connectionId: 'conn-1',
        payload: { kind: 'dm' },
      });

      expect(fetchHarness.requireCall().body).toEqual({
        channel: '/schema/user/updates',
        connectionId: 'conn-1',
        payload: { kind: 'dm' },
      });
    });

    /*
    Scenario: Pushing an array payload
    Given a channel and an array payload
    When pushToChannel is called
    Then sends the array payload verbatim to the server
    */
    it('should push array payload verbatim', async () => {
      await sdk.pushToChannel('/qoden/OpenOrders', { payload: [{ orderId: 'grid-1' }] });

      expect(fetchHarness.requireCall().body).toMatchObject({
        channel: '/qoden/OpenOrders',
        payload: [{ orderId: 'grid-1' }],
      });
    });

    /*
    Scenario: Pushing with a delivery delay beyond 24h
    Given a duration string greater than 24h
    When pushToChannel is called
    Then forwards the resolved delay without the example delay bound
    */
    it('should accept delivery delays beyond 24h', async () => {
      await sdk.pushToChannel('/schema/user/updates', { delay: '25h' });

      expect(fetchHarness.requireCall().body).toEqual({
        channel: '/schema/user/updates',
        delay: 90_000_000,
      });
    });

    /*
    Scenario: Pushing without a channel
    Given an empty channel
    When pushToChannel is called
    Then throws without calling the server
    */
    it('should throw when channel is empty', async () => {
      const error = await captureRejection(() => sdk.pushToChannel('', { payload: {} }));

      expect(error).toBeInstanceOf(OASMockValidationError);
      expect(error).toMatchObject({ message: 'Channel is required' });
      expect(fetchHarness.calls).toHaveLength(0);
    });
  });

  describe('getConsumerList', () => {
    /*
    Scenario: Listing consumers with channel filter
    Given a channel and server consumers
    When getConsumerList is called
    Then maps consumers into SDK wrappers
    */
    it('should map consumers into wrappers', async () => {
      fetchHarness.reply('GET', '/_mock/async/consumers', {
        consumers: [
          { connectionId: 'conn-1', channel: '/schema/user/updates', protocol: 'ws', streams: [] },
        ],
      });

      const consumers = await sdk.getConsumerList('/schema/user/updates');

      const call = fetchHarness.requireCall();
      expect(call.method).toBe('GET');
      expect(call.path).toBe('/_mock/async/consumers');
      expect(call.query.get('channel')).toBe('/schema/user/updates');
      expect(consumers).toHaveLength(1);
      expect(consumers[0]).toMatchObject({
        connectionId: 'conn-1',
        channel: '/schema/user/updates',
        protocol: 'ws',
      });
      expect(typeof consumers[0]?.disconnect).toBe('function');
      expect(typeof consumers[0]?.push).toBe('function');
    });

    /*
    Scenario: Mapping the SignalR upgrade path onto consumers
    Given a signalr consumer with a per-account upgrade path
    When getConsumerList is called
    Then the consumer wrapper exposes the path
    */
    it('should map signalr upgrade path onto consumer', async () => {
      fetchHarness.reply('GET', '/_mock/async/consumers', {
        consumers: [
          {
            connectionId: 'conn-1',
            channel: '/qoden/OpenOrders',
            protocol: 'signalr',
            path: '/qoden/ws/account/qa-A',
            streams: [],
          },
        ],
      });

      const consumers = await sdk.getConsumerList('/qoden/OpenOrders');

      expect(consumers[0]).toMatchObject({
        connectionId: 'conn-1',
        channel: '/qoden/OpenOrders',
        protocol: 'signalr',
        path: '/qoden/ws/account/qa-A',
      });
    });

    /*
    Scenario: Listing all consumers without filter
    Given no channel
    When asyncConsumers.getList is called
    Then requests consumers without a channel query
    */
    it('should list all consumers via asyncConsumers facade', async () => {
      await expect(sdk.asyncConsumers.getList()).resolves.toEqual([]);

      const call = fetchHarness.requireCall();
      expect(call.path).toBe('/_mock/async/consumers');
      expect(call.query.has('channel')).toBe(false);
    });

    /*
    Scenario: Disconnecting a consumer through the asyncConsumers facade
    Given a connection id and close-control options
    When asyncConsumers.disconnect is called
    Then it sends the DELETE request with the close controls
    */
    it('should disconnect a consumer via asyncConsumers facade', async () => {
      await expect(
        sdk.asyncConsumers.disconnect('conn-7', { code: 1000, reason: 'bye', abrupt: true })
      ).resolves.toBeUndefined();

      const call = fetchHarness.requireCall();
      expect(call.method).toBe('DELETE');
      expect(call.path).toBe('/_mock/async/consumers/conn-7');
      expect(Object.fromEntries(call.query)).toEqual({
        code: '1000',
        reason: 'bye',
        abrupt: 'true',
      });
    });

    /*
    Scenario: Listing consumers with no response data
    Given the server returns an empty response object
    When getConsumerList is called
    Then returns an empty array
    */
    it('should return empty list when response data is absent', async () => {
      fetchHarness.reply('GET', '/_mock/async/consumers', {});

      const result = await sdk.getConsumerList();

      expect(result).toEqual([]);
    });

    /*
    Scenario: Rejecting malformed server consumer records
    Given malformed consumer records or response containers
    When getConsumerList is called
    Then it throws an OASMockApiError carrying the malformed record
    */
    it.each<[string, unknown, string, unknown?]>([
      [
        'non-object item',
        { consumers: [null] },
        'Malformed consumer record: expected an object',
        null,
      ],
      [
        'missing connectionId',
        { consumers: [{ channel: '/ch', protocol: 'ws' }] },
        'Malformed consumer record: connectionId must be a non-empty string',
        { channel: '/ch', protocol: 'ws' },
      ],
      [
        'empty channel',
        { consumers: [{ connectionId: 'conn-1', channel: '', protocol: 'ws' }] },
        'Malformed consumer record: channel must be a non-empty string',
        { connectionId: 'conn-1', channel: '', protocol: 'ws' },
      ],
      [
        'invalid protocol',
        { consumers: [{ connectionId: 'conn-1', channel: '/ch', protocol: 'http' }] },
        'Malformed consumer record: protocol must be "ws" or "signalr"',
        { connectionId: 'conn-1', channel: '/ch', protocol: 'http' },
      ],
      [
        'non-array consumers',
        { consumers: {} },
        'Malformed consumer list response: consumers must be an array',
      ],
    ])('should reject a consumer response with %s', async (_label, response, message, details) => {
      fetchHarness.reply('GET', '/_mock/async/consumers', response);

      const error = await captureRejection(() => sdk.getConsumerList());

      expect(error).toBeInstanceOf(OASMockApiError);
      expect(error).toMatchObject({ message, ...(details !== undefined ? { details } : {}) });
    });
  });

  describe('disconnectConsumer', () => {
    /*
    Scenario: Disconnecting consumer with abrupt flag
    Given a connection id and abrupt option
    When disconnectConsumer is called
    Then sends query with abrupt true
    */
    it('should send close control query params', async () => {
      await sdk.disconnectConsumer('conn-9', { abrupt: true });

      const call = fetchHarness.requireCall();
      expect(call.method).toBe('DELETE');
      expect(call.path).toBe('/_mock/async/consumers/conn-9');
      expect(Object.fromEntries(call.query)).toEqual({ abrupt: 'true' });
    });

    /*
    Scenario: Disconnecting consumer without options
    Given a connection id only
    When disconnectConsumer is called
    Then omits the query parameter
    */
    it('should omit query when no options provided', async () => {
      await sdk.disconnectConsumer('conn-9');

      const call = fetchHarness.requireCall();
      expect(call.path).toBe('/_mock/async/consumers/conn-9');
      expect(call.query.toString()).toBe('');
    });

    /*
    Scenario: Disconnecting consumer without a connection id
    Given an empty connection id
    When disconnectConsumer is called
    Then throws without calling the server
    */
    it('should throw when connectionId is empty', async () => {
      const error = await captureRejection(() => sdk.disconnectConsumer(''));

      expect(error).toBeInstanceOf(OASMockValidationError);
      expect(error).toMatchObject({ message: 'Connection ID is required' });
      expect(fetchHarness.calls).toHaveLength(0);
    });
  });

  describe('asyncChannel', () => {
    /*
    Scenario: Creating an async channel facade with the default protocol
    Given an SDK instance and an address
    When asyncChannel is called without a protocol and an example is registered
    Then the wire request uses the default ws protocol
    */
    it('should create a channel with the default ws protocol', async () => {
      fetchHarness.reply('POST', '/_mock/examples', { success: true, id: 'async-1' });

      const id = await sdk
        .asyncChannel('/schema-prefix/user/updates')
        .onEvent('user.created')
        .push({ ok: true });

      expect(id).toBe('async-1');
      expect(fetchHarness.requireCall().body).toEqual({
        channel: '/schema-prefix/user/updates',
        protocol: 'ws',
        conditions: { '{$event.name}': 'user.created' },
        response: { code: 200, body: { ok: true } },
      });
    });

    /*
    Scenario: Creating an async channel facade bound to a SignalR hub
    Given an SDK instance, an address, and the signalr protocol
    When asyncChannel is called and an interval example is registered
    Then the wire request uses the signalr protocol
    */
    it('should create a channel with the signalr protocol', async () => {
      fetchHarness.reply('POST', '/_mock/examples', { success: true, id: 'async-2' });

      const id = await sdk
        .asyncChannel('/qoden/OpenOrders', 'signalr')
        .onInterval('1s')
        .push({ grid: [] });

      expect(id).toBe('async-2');
      expect(fetchHarness.requireCall().body).toEqual({
        channel: '/qoden/OpenOrders',
        protocol: 'signalr',
        interval: 1000,
        response: { code: 200, body: { grid: [] } },
      });
    });
  });

  describe('state facade', () => {
    /*
    Scenario: Listing all state namespaces through the facade
    Given a server returning namespaced state
    When sdk.state.list is called
    Then returns the snapshot data
    */
    it('should list state via the facade', async () => {
      fetchHarness.reply('GET', '/_mock/state', {
        data: { '': { a: 1 }, v1: { b: 2 } },
      });

      const result = await sdk.state.list();

      expect(fetchHarness.requireCall().path).toBe('/_mock/state');
      expect(result).toEqual({ '': { a: 1 }, v1: { b: 2 } });
    });

    /*
    Scenario: Reading a namespace while preserving its leading slash
    Given a namespace '/v1/'
    When sdk.state.get is called
    Then queries the raw schema-prefix namespace '/v1'
    */
    it('should preserve the schema-prefix namespace when reading state', async () => {
      fetchHarness.reply('GET', '/_mock/state//v1', { data: { a: 1 } });

      const result = await sdk.state.get('/v1/');

      expect(fetchHarness.requireCall().path).toBe('/_mock/state//v1');
      expect(result).toEqual({ a: 1 });
    });

    /*
    Scenario: Reading a missing namespace response
    Given the server returns an empty response object
    When sdk.state.get is called
    Then returns an empty state map
    */
    it('should return empty map when state response is absent', async () => {
      fetchHarness.reply('GET', '/_mock/state/v1', {});

      await expect(sdk.state.get('v1')).resolves.toEqual({});
    });

    /*
    Scenario: Writing state with operators
    Given operator entries and a namespace
    When sdk.state.set is called
    Then forwards the values map to the server
    */
    it('should write state values via the facade', async () => {
      const values = { 'orders.count': { increment: 1 }, obsolete: null };

      await sdk.state.set(values, '/v1');

      expect(fetchHarness.requireCall()).toMatchObject({
        method: 'POST',
        path: '/_mock/state//v1',
        body: { values },
      });
    });

    /*
    Scenario: Accepting server-compatible mixed and numeric-string state operators
    Given mixed operator keys, ignored non-winning payloads, extra keys, and numeric-string increments
    When sdk.state.set is called
    Then forwards the values map unchanged to the server
    */
    it('should accept mixed operators, extra keys, and numeric-string increments', async () => {
      const values: TStateValues = {
        count: { increment: '2.5', append: 'ignored' },
        replaced: { value: 4, increment: 'nope' },
        extra: { value: 1, extra: true },
        explicitNull: { value: null },
      };

      await sdk.state.set(values);

      const call = fetchHarness.requireCall();
      expect(call.path).toBe('/_mock/state');
      expect(call.body).toEqual({ values });
    });

    /*
    Scenario: Clearing a state namespace
    Given a namespace
    When sdk.state.clearNamespace is called
    Then invokes the namespace clear operation
    */
    it('should clear a state namespace', async () => {
      await sdk.state.clearNamespace('/v1');

      expect(fetchHarness.requireCall()).toMatchObject({
        method: 'DELETE',
        path: '/_mock/state//v1',
      });
    });

    /*
    Scenario: Clearing all state
    Given the clearAll helper
    When sdk.state.clearAll is called
    Then invokes the clear all operation
    */
    it('should clear all state', async () => {
      await sdk.state.clearAll();

      expect(fetchHarness.requireCall()).toMatchObject({
        method: 'DELETE',
        path: '/_mock/state',
      });
    });

    /*
    Scenario: Clearing the empty namespace by default
    Given no namespace argument
    When sdk.state.clearNamespace is called
    Then clears the empty namespace
    */
    it('should clear the empty namespace by default', async () => {
      await sdk.state.clearNamespace();

      expect(fetchHarness.requireCall()).toMatchObject({
        method: 'DELETE',
        path: '/_mock/state/',
      });
    });

    /*
    Scenario: Rejecting dot-segment state namespaces before HTTP calls
    Given a dot-segment namespace
    When state.get, state.set, and state.clearNamespace are called
    Then each rejects with a clear error and makes no HTTP request
    */
    it.each(['.', '..'])('should reject dot-segment namespace %s', async (namespace) => {
      for (const action of [
        () => sdk.state.get(namespace),
        () => sdk.state.set({ a: 1 }, namespace),
        () => sdk.state.clearNamespace(namespace),
      ]) {
        const error = await captureRejection(action);
        expect(error).toBeInstanceOf(OASMockValidationError);
      }
      expect(fetchHarness.calls).toHaveLength(0);
    });

    /*
    Scenario: Rejecting malformed state operator shapes before HTTP calls
    Given state values with invalid increment, append, merge, or value operators
    When sdk.state.set is called
    Then it rejects with OASMockValidationError and makes no HTTP request
    */
    it.each<[string, TStateValues]>([
      ['empty map', {}],
      ['whitespace-padded increment string', { count: { increment: ' 2 ' } }],
      ['non-array append', { items: { append: 'x' as unknown as unknown[] } }],
      ['array merge', { config: { merge: [] as unknown as Record<string, unknown> } }],
      ['undefined entry', { current: undefined } as unknown as TStateValues],
    ])('should reject malformed state values with %s', async (_label, values) => {
      const error = await captureRejection(() => sdk.state.set(values));

      expect(error).toBeInstanceOf(OASMockValidationError);
      expect(fetchHarness.calls).toHaveLength(0);
    });

    /*
    Scenario: Rejecting malformed state snapshot and namespace responses
    Given state list or get responses with malformed data shapes
    When the state read facade methods are called
    Then they reject with OASMockApiError
    */
    it('should reject malformed state response data', async () => {
      fetchHarness.reply('GET', '/_mock/state', { data: [] });

      const listError = await captureRejection(() => sdk.state.list());
      expect(listError).toBeInstanceOf(OASMockApiError);

      fetchHarness.reply('GET', '/_mock/state/v1', { data: 'state' });
      const getError = await captureRejection(() => sdk.state.get('v1'));
      expect(getError).toBeInstanceOf(OASMockApiError);
    });
  });

  describe('v0.1.3 request history', () => {
    /*
    Scenario: Preserving v0.1.3 history metadata
    Given history items containing seq, protocol, direction, resolvedPath, responseCode, and delay
    When getRequestList is called
    Then maps all metadata fields
    */
    it('should preserve v0.1.3 history fields', async () => {
      fetchHarness.reply('GET', '/_mock/requests', {
        data: [
          {
            seq: 7,
            ts: 100,
            url: 'http://localhost/orders/1',
            method: 'async',
            protocol: 'ws',
            direction: 'in',
            resolvedPath: '/orders/1',
            responseCode: 0,
            delay: 25,
            headers: {},
          },
        ],
      });

      const result = await sdk.getRequestList();

      expect(result[0]).toMatchObject({
        seq: 7,
        protocol: 'ws',
        direction: 'in',
        resolvedPath: '/orders/1',
        responseCode: 0,
        delay: 25,
        method: 'async',
      });
    });

    /*
    Scenario: Forwarding new history filters
    Given pathGlob, pathPrefix, protocol, responseCode, order, and cursor options
    When getRequestList is called
    Then maps options to wire query parameters
    */
    it('should map new history filters', async () => {
      await sdk.getRequestList({
        pathGlob: '/orders/*',
        pathPrefix: '/orders',
        protocol: 'http',
        responseCode: 201,
        bodyFields: { 'items.id': '1' },
        queryFields: { page: '2' },
        order: 'asc',
        fromSeq: 10,
      });

      expect(Object.fromEntries(fetchHarness.requireCall().query)).toEqual({
        path_glob: '/orders/*',
        path_prefix: '/orders',
        protocol: 'http',
        response_code: '201',
        'body.items.id': '1',
        'query.page': '2',
        order: 'asc',
        from_seq: '10',
      });
    });

    /*
    Scenario: Encoding history field filter names before forwarding
    Given bodyFields and queryFields with reserved query characters
    When getRequestList is called
    Then forwards percent-encoded field names to the server
    */
    it('should encode history field filter names', async () => {
      await sdk.getRequestList({
        bodyFields: { 'a&b': '1' },
        queryFields: { 'a&b': '2' },
      });

      expect(fetchHarness.requireCall().url.search).toBe('?body.a%26b=1&query.a%26b=2');
    });
  });

  describe('v0.1.3 example options', () => {
    /*
    Scenario: Forwarding sync delay and drop
    Given response data with delay and drop
    When setExample is called
    Then sends top-level delay and drop to the server
    */
    it('should forward sync delay and drop', async () => {
      fetchHarness.reply('POST', '/_mock/examples', { success: true, id: 'ex-1' });

      await sdk.setExample({ path: '/test' }, { code: 200, delay: '250ms', drop: 'close' });

      expect(fetchHarness.requireCall().body).toMatchObject({ delay: 250, drop: 'close' });
    });

    /*
    Scenario: Rejecting sync example delays beyond 24h
    Given response data with a delay above the example delay bound
    When setExample is called
    Then throws before calling the server
    */
    it('should reject sync example delays above 24h', async () => {
      const error = await captureRejection(() =>
        sdk.setExample({ path: '/test' }, { code: 200, delay: 86_400_001 })
      );

      expect(error).toBeInstanceOf(OASMockValidationError);
      expect((error as Error).message).toMatch(/Invalid delay/);
      expect(fetchHarness.calls).toHaveLength(0);
    });

    /*
    Scenario: Forwarding sync response codes outside the async range
    Given sync response data with integer codes below 100 or above 599
    When setExample is called
    Then the integer code is forwarded without local range rejection
    */
    it.each([99, 600])('should forward sync response code %s', async (code) => {
      fetchHarness.reply('POST', '/_mock/examples', { success: true, id: 'ex-1' });

      await sdk.setExample({ path: '/test' }, { code });

      expect(fetchHarness.requireCall().body).toMatchObject({ response: { code } });
    });
  });

  describe('management stream filters', () => {
    /*
    Scenario: Lazily constructing the management stream on first subscription
    Given an SDK configured with stream options
    When sdk.on is called with a filter object
    Then one stream socket opens with the derived URL and receives filtered envelopes
    */
    it('should lazily open the stream and subscribe with filters', () => {
      const target = new MockSDK('https://example.com/', {
        wsFactory: wsHarness.wsFactory,
        fetch: fetchHarness.fetch,
      });
      const handler = vi.fn();
      const filters: IStreamFilters = { types: ['request', 'response'], protocols: 'http' };

      expect(wsHarness.wsFactory).not.toHaveBeenCalled();
      const off = target.on(filters, handler);

      expect(wsHarness.sockets).toHaveLength(1);
      const socket = wsHarness.requireSocket();
      expect(socket.url).toBe(
        'wss://example.com/_mock/stream?types=request.*,response.*&protocols=http'
      );
      expect(socketQuery(socket)).toEqual({
        types: 'request.*,response.*',
        protocols: 'http',
      });

      socket.emitMessage({
        type: 'request',
        ts: 1,
        request: {
          action: 'accepted',
          requestId: 'r-1',
          method: 'GET',
          protocol: 'http',
          path: '/a',
        },
      });

      expect(handler).toHaveBeenCalledWith(expect.objectContaining({ type: 'request' }));
      off();
      expect(socket.closed).toBe(true);
    });

    /*
    Scenario: Opening separate sockets for distinct filter sets
    Given an SDK with a management stream
    When two different filter sets subscribe
    Then each gets its own socket and unsubscribing closes only its own socket
    */
    it('should separate distinct filter sets and close each socket independently', () => {
      const firstHandler = vi.fn();
      const secondHandler = vi.fn();

      const offFirst = sdk.on({ types: 'request' }, firstHandler);
      const offSecond = sdk.on({ types: 'response' }, secondHandler);

      expect(wsHarness.sockets).toHaveLength(2);
      const [first, second] = wsHarness.sockets;
      expect(first && socketQuery(first)).toEqual({ types: 'request.*' });
      expect(second && socketQuery(second)).toEqual({ types: 'response.*,request.*' });

      offFirst();
      expect(first?.closed).toBe(true);
      expect(second?.closed).toBe(false);
      offSecond();
      expect(second?.closed).toBe(true);
    });

    /*
    Scenario: Sharing one socket for identical filter sets
    Given an SDK with a management stream
    When two identical filter sets subscribe
    Then they share one socket until the last handler unsubscribes
    */
    it('should share one socket for identical filters until the last unsubscribe', () => {
      const firstEnvelopes: unknown[] = [];
      const secondEnvelopes: unknown[] = [];

      const offFirst = sdk.on({ types: 'request' }, (envelope) => firstEnvelopes.push(envelope));
      const offSecond = sdk.on({ types: 'request' }, (envelope) => secondEnvelopes.push(envelope));

      expect(wsHarness.sockets).toHaveLength(1);
      const socket = wsHarness.requireSocket();
      expect(socketQuery(socket)).toEqual({ types: 'request.*' });

      socket.emitMessage({
        type: 'request',
        ts: 1,
        request: { action: 'accepted', requestId: 'r-1' },
      });
      expect(firstEnvelopes).toEqual([
        expect.objectContaining({
          type: 'request',
          request: expect.objectContaining({ requestId: 'r-1' }),
        }),
      ]);
      expect(secondEnvelopes).toEqual([
        expect.objectContaining({
          type: 'request',
          request: expect.objectContaining({ requestId: 'r-1' }),
        }),
      ]);

      offFirst();
      expect(socket.closed).toBe(false);
      offSecond();
      expect(socket.closed).toBe(true);
    });
  });

  describe('stream subscription selectors', () => {
    /*
    Scenario: Mapping selector methods to management stream filter queries
    Given subscription calls with type, event, merged options, and ignored types
    When sdk.onType, sdk.onEvent, or legacy sdk.on is called
    Then the socket opens with the expected server filter query
    */
    it.each<[string, (target: MockSDK) => Unsubscribe, Record<string, string>]>([
      ['onType request', (target) => target.onType('request', () => {}), { types: 'request.*' }],
      [
        'onType subscribed',
        (target) => target.onType('subscribed', () => {}),
        { types: 'subscribed' },
      ],
      [
        'onEvent request name',
        (target) => target.onEvent('request', () => {}),
        { events: 'request', types: 'event' },
      ],
      ['onEvent wildcard empty name', (target) => target.onEvent('', () => {}), { types: 'event' }],
      ['legacy push selector', (target) => target.on('push', () => {}), { types: 'push' }],
      [
        'onEvent merged options ignoring supplied types',
        (target) =>
          target.onEvent('user.created', () => {}, {
            methods: ['POST'],
            pathPrefixes: '/orders',
            protocols: 'http',
            types: 'request',
          } as IStreamFilters),
        {
          events: 'user.created',
          types: 'event',
          methods: 'POST',
          path_prefixes: '/orders',
          protocols: 'http',
        },
      ],
      [
        'onType merged options',
        (target) =>
          target.onType('request', () => {}, {
            methods: ['GET'],
            pathPrefixes: '/orders',
            protocols: 'http',
          }),
        {
          types: 'request.*',
          methods: 'GET',
          path_prefixes: '/orders',
          protocols: 'http',
        },
      ],
      [
        'onType ignoring supplied types',
        (target) =>
          target.onType('request', () => {}, {
            methods: 'POST',
            types: ['response'],
          } as IStreamFilters),
        { types: 'request.*', methods: 'POST' },
      ],
      [
        'legacy on selector ignoring supplied types',
        (target) =>
          target.on('push', () => {}, { types: 'request', methods: 'POST' } as IStreamFilters),
        { types: 'push', methods: 'POST' },
      ],
      [
        'event string on selector ignoring supplied types',
        (target) =>
          target.on('user.created', () => {}, {
            types: 'response',
            methods: 'POST',
          } as IStreamFilters),
        { events: 'user.created', types: 'event', methods: 'POST' },
      ],
    ])('should apply %s', (_name, subscribe, expectedQuery) => {
      const off = subscribe(sdk);

      expect(wsHarness.sockets).toHaveLength(1);
      const socket = wsHarness.requireSocket();
      expect(socketQuery(socket)).toEqual(expectedQuery);
      off();
      expect(socket.closed).toBe(true);
    });

    /*
    Scenario: Rejecting invalid onType selectors before subscribing
    Given an empty, whitespace, non-string, or unknown kind
    When sdk.onType is called
    Then it throws OASMockValidationError synchronously and never opens a socket
    */
    it.each<[string, unknown]>([
      ['empty', ''],
      ['whitespace', '   '],
      ['non-string', 42],
      ['unknown', 'requst'],
    ])('should reject invalid onType(%s) without subscribing', (_name, kind) => {
      const error = captureError(() => sdk.onType(kind as 'request', () => {}));

      expect(error).toBeInstanceOf(OASMockValidationError);
      expect(wsHarness.wsFactory).not.toHaveBeenCalled();
      expect(wsHarness.sockets).toHaveLength(0);
    });

    /*
    Scenario: Inferring a request envelope from a scalar types filter
    Given a callback that reads the request payload without an annotation
    When sdk.on is called with types 'request'
    Then the callback is typed as a request envelope and receives matching envelopes
    */
    it('should infer a request envelope from scalar types filter', () => {
      const requestIds: Array<string | undefined> = [];

      const off = sdk.on({ types: 'request' }, (envelope) => {
        requestIds.push(envelope.request.requestId);
      });

      const socket = wsHarness.requireSocket();
      expect(socketQuery(socket)).toEqual({ types: 'request.*' });
      socket.emitMessage({
        type: 'request',
        ts: 1,
        request: { action: 'accepted', requestId: 'r-1' },
      });

      expect(requestIds).toEqual(['r-1']);
      off();
    });

    /*
    Scenario: Inferring a request envelope from a readonly tuple types filter
    Given a callback that reads the request payload without an annotation
    When sdk.on is called with a one-element readonly types array
    Then the callback is typed as a request envelope and receives matching envelopes
    */
    it('should infer a request envelope from a readonly tuple types filter', () => {
      const requestIds: Array<string | undefined> = [];

      const off = sdk.on({ types: ['request'] as const }, (envelope) => {
        requestIds.push(envelope.request.requestId);
      });

      const socket = wsHarness.requireSocket();
      expect(socketQuery(socket)).toEqual({ types: 'request.*' });
      socket.emitMessage({
        type: 'request',
        ts: 1,
        request: { action: 'accepted', requestId: 'r-2' },
      });

      expect(requestIds).toEqual(['r-2']);
      off();
    });
  });

  describe('stream lifecycle', () => {
    /*
    Scenario: Closing an active management stream
    Given an active management stream subscription
    When sdk.close or sdk.dispose is called
    Then the management stream socket is closed
    */
    it.each(['close', 'dispose'] as const)('should close the management stream on %s', (method) => {
      sdk.onType('request', () => {});
      const socket = wsHarness.requireSocket();

      sdk[method]();

      expect(socket.closed).toBe(true);
    });

    /*
    Scenario: Tearing down before any stream exists
    Given an SDK that has not subscribed to the management stream
    When close and dispose are called
    Then no socket is constructed and no error is thrown
    */
    it('should tolerate teardown before any stream exists', () => {
      expect(() => {
        sdk.close();
        sdk.dispose();
      }).not.toThrow();
      expect(wsHarness.wsFactory).not.toHaveBeenCalled();
      expect(wsHarness.sockets).toHaveLength(0);
    });

    /*
    Scenario: Calling stream teardown repeatedly
    Given a management stream subscription
    When close and dispose are called multiple times
    Then the socket closes once and no error is thrown
    */
    it('should tolerate repeated close and dispose calls', () => {
      sdk.onType('request', () => {});
      const socket = wsHarness.requireSocket();

      expect(() => {
        sdk.close();
        sdk.close();
        sdk.dispose();
        sdk.dispose();
      }).not.toThrow();
      expect(socket.closeCalls).toHaveLength(1);
    });

    /*
    Scenario: Subscribing again after close
    Given a management stream that was closed
    When a new subscription is made
    Then a fresh socket opens and closes on unsubscribe
    */
    it('should allow subscribing again after close', () => {
      const offFirst = sdk.onType('request', () => {});
      const firstSocket = wsHarness.requireSocket();
      sdk.close();

      const offSecond = sdk.onType('request', () => {});

      expect(wsHarness.sockets).toHaveLength(2);
      expect(firstSocket.closed).toBe(true);
      const secondSocket = wsHarness.requireSocket();
      expect(secondSocket.closed).toBe(false);
      offSecond();
      expect(secondSocket.closed).toBe(true);
      offFirst();
    });
  });

  describe('stream diagnostics and inherited hooks', () => {
    /*
    Scenario: Receiving malformed-frame debug records through the public hook
    Given an SDK configured with onStreamDebug and onStreamError
    When a malformed stream frame arrives
    Then only the debug hook receives the structured record
    */
    it('should deliver malformed frame diagnostics to onStreamDebug', () => {
      const onStreamError = vi.fn();
      const onStreamDebug = vi.fn();
      const target = new MockSDK(BASE_URL, {
        fetch: fetchHarness.fetch,
        wsFactory: wsHarness.wsFactory,
        onStreamError,
        onStreamDebug,
      });
      const off = target.onType('request', () => {});

      wsHarness.requireSocket().emitMessage('not-json');

      expect(onStreamDebug).toHaveBeenCalledWith(
        expect.objectContaining({ event: 'inbound-frame-ignored', reason: 'invalid-json' })
      );
      expect(onStreamError).not.toHaveBeenCalled();
      off();
    });

    /*
    Scenario: Receiving stream errors through the public hook
    Given an SDK configured with onStreamError
    When the active socket emits an error event
    Then the error hook receives an Error
    */
    it('should deliver stream errors to onStreamError', () => {
      const onStreamError = vi.fn();
      const target = new MockSDK(BASE_URL, {
        fetch: fetchHarness.fetch,
        wsFactory: wsHarness.wsFactory,
        onStreamError,
      });
      const off = target.onType('request', () => {});

      wsHarness.requireSocket().emit('error', { message: 'boom' });

      expect(onStreamError).toHaveBeenCalledWith(expect.any(Error));
      off();
    });

    /*
    Scenario: Inheriting onStreamDebug on scopes
    Given a parent SDK configured with onStreamDebug
    When a scope opens its own stream and receives a malformed frame
    Then the scope reports the frame through the inherited debug hook
    */
    it('should inherit onStreamDebug on scopes', () => {
      const debugRecords: unknown[] = [];
      const parent = new MockSDK(BASE_URL, {
        fetch: fetchHarness.fetch,
        wsFactory: wsHarness.wsFactory,
        onStreamDebug: (record) => debugRecords.push(record),
      });
      const scope = parent.createScope();

      const off = scope.onType('request', () => {});
      wsHarness.requireSocket().emitMessage('not-json');

      expect(debugRecords).toEqual([
        expect.objectContaining({ event: 'inbound-frame-ignored', reason: 'invalid-json' }),
      ]);
      off();
    });

    /*
    Scenario: Disabling inherited onStreamDebug on a scope
    Given a parent SDK configured with onStreamDebug
    When a scope explicitly passes onStreamDebug undefined and receives a malformed frame
    Then no debug hook is invoked
    */
    it('should disable inherited onStreamDebug with explicit undefined', () => {
      const onStreamDebug = vi.fn();
      const parent = new MockSDK(BASE_URL, {
        fetch: fetchHarness.fetch,
        wsFactory: wsHarness.wsFactory,
        onStreamDebug,
      });
      const scope = parent.createScope({ onStreamDebug: undefined });

      const off = scope.onType('request', () => {});
      wsHarness.requireSocket().emitMessage('not-json');

      expect(onStreamDebug).not.toHaveBeenCalled();
      off();
    });

    /*
    Scenario: Inheriting onStreamError on scopes
    Given a parent SDK configured with onStreamError
    When a scope opens its own stream and the socket errors
    Then the scope reports the error through the inherited error hook
    */
    it('should inherit onStreamError on scopes', () => {
      const streamErrors: Error[] = [];
      const parent = new MockSDK(BASE_URL, {
        fetch: fetchHarness.fetch,
        wsFactory: wsHarness.wsFactory,
        onStreamError: (error) => streamErrors.push(error),
      });
      const scope = parent.createScope();

      const off = scope.onType('request', () => {});
      wsHarness.requireSocket().emit('error', { message: 'boom' });

      expect(streamErrors).toEqual([expect.any(Error)]);
      off();
    });

    /*
    Scenario: Disabling inherited onStreamError on a scope
    Given a parent SDK configured with onStreamError
    When a scope explicitly passes onStreamError undefined and the socket errors
    Then no error hook is invoked
    */
    it('should disable inherited onStreamError with explicit undefined', () => {
      const onStreamError = vi.fn();
      const parent = new MockSDK(BASE_URL, {
        fetch: fetchHarness.fetch,
        wsFactory: wsHarness.wsFactory,
        onStreamError,
      });
      const scope = parent.createScope({ onStreamError: undefined });

      const off = scope.onType('request', () => {});
      wsHarness.requireSocket().emit('error', { message: 'boom' });

      expect(onStreamError).not.toHaveBeenCalled();
      off();
    });
  });

  describe('facade input validation', () => {
    /*
    Scenario: Rejecting invalid paths and methods in onRequest
    Given an empty/whitespace path or an invalid method
    When onRequest is called
    Then it throws OASMockValidationError before creating a builder
    */
    it.each<[string, unknown, unknown]>([
      ['empty path', '', undefined],
      ['whitespace path', '   ', undefined],
      ['lowercase method', '/x', 'post'],
      ['unknown method', '/x', 'BAD'],
    ])('should reject %s', (_name, path, method) => {
      expect(() => sdk.onRequest(path as string, method as TMethod | undefined)).toThrow(
        OASMockValidationError
      );
    });

    /*
    Scenario: Rejecting malformed response data through the request builder before HTTP
    Given a request builder and malformed response data
    When respondWith or respondWithOnce is called
    Then it rejects with OASMockValidationError without calling the server
    */
    it.each<[string, (target: MockSDK) => Promise<string>]>([
      ['respondWith null', (target) => target.onRequest('/test').respondWith(null as never)],
      [
        'respondWith invalid code',
        (target) => target.onRequest('/test').respondWith({ code: 200.5 }),
      ],
      [
        'respondWithOnce null',
        (target) => target.onRequest('/test').respondWithOnce(null as never),
      ],
      [
        'respondWithOnce invalid code',
        (target) => target.onRequest('/test').respondWithOnce({ code: 200.5 }),
      ],
    ])('request builder should reject %s before HTTP', async (_name, call) => {
      const error = await captureRejection(() => call(sdk));

      expect(error).toBeInstanceOf(OASMockValidationError);
      expect(fetchHarness.calls).toHaveLength(0);
    });

    /*
    Scenario: Rejecting malformed setExample conditions
    Given non-object conditions, missing/empty path, invalid method, or invalid condition values
    When setExample is called
    Then it rejects with OASMockValidationError without calling the server
    */
    it.each<[string, unknown]>([
      ['null conditions', null],
      ['array conditions', []],
      ['string conditions', 'conditions'],
      ['missing path', {}],
      ['empty path', { path: '' }],
      ['lowercase method', { path: '/x', method: 'post' }],
      ['unknown method', { path: '/x', method: 'BAD' }],
      ['array query condition value', { path: '/x', '{$request.query.id}': ['1'] }],
      ['null cookie condition value', { path: '/x', '{$request.cookie.session}': null }],
    ])('should reject %s', async (_name, conditions) => {
      const error = await captureRejection(() =>
        sdk.setExample(conditions as IRequestConditions, { code: 200 })
      );

      expect(error).toBeInstanceOf(OASMockValidationError);
      expect(fetchHarness.calls).toHaveLength(0);
    });

    /*
    Scenario: Rejecting malformed setExample response data
    Given non-object response data, non-integer codes, flags, headers, or unknown keys
    When setExample is called
    Then it rejects with OASMockValidationError without calling the server
    */
    it.each<[string, unknown]>([
      ['null response data', null],
      ['array response data', []],
      ['fractional code', { code: 200.5 }],
      ['non-boolean once', { code: 200, once: 'yes' }],
      ['non-boolean validate', { code: 200, validate: 1 }],
      ['non-record headers', { code: 200, headers: [] }],
      ['non-string header value', { code: 200, headers: { x: 1 } }],
      ['unknown key with undefined value', { body: {}, typo: undefined }],
    ])('should reject %s', async (_name, responseData) => {
      const error = await captureRejection(() =>
        sdk.setExample({ path: '/test' }, responseData as IResponseData)
      );

      expect(error).toBeInstanceOf(OASMockValidationError);
      expect(fetchHarness.calls).toHaveLength(0);
    });

    /*
    Scenario: Rejecting malformed fireEvent options
    Given non-object options, invalid payload/global fields, or unknown keys
    When fireEvent is called
    Then it rejects with OASMockValidationError without calling the server
    */
    it.each<[string, IFireEventOptions | unknown]>([
      ['null options', null],
      ['array payload', { payload: [] }],
      ['non-boolean global', { global: 'yes' }],
      ['unknown key', { payload: {}, typo: true }],
      ['unknown key with undefined value', { payload: {}, typo: undefined }],
    ])('fireEvent should reject %s', async (_name, options) => {
      const error = await captureRejection(() =>
        sdk.fireEvent('user.created', options as IFireEventOptions)
      );

      expect(error).toBeInstanceOf(OASMockValidationError);
      expect(fetchHarness.calls).toHaveLength(0);
    });

    /*
    Scenario: Rejecting malformed pushToChannel options
    Given non-object options, empty connection IDs, or unknown keys
    When pushToChannel is called
    Then it rejects with OASMockValidationError without calling the server
    */
    it.each<[string, unknown]>([
      ['null options', null],
      ['array options', []],
      ['empty connection id', { connectionId: '', payload: {} }],
      ['non-string connection id', { connectionId: 1, payload: {} }],
      ['unknown key with undefined value', { payload: {}, typo: undefined }],
    ])('pushToChannel should reject %s', async (_name, options) => {
      const error = await captureRejection(() =>
        sdk.pushToChannel('/ch', options as IPushMessageOptions)
      );

      expect(error).toBeInstanceOf(OASMockValidationError);
      expect(fetchHarness.calls).toHaveLength(0);
    });

    /*
    Scenario: Rejecting malformed disconnectConsumer options
    Given non-object options, invalid close controls, or unknown keys
    When disconnectConsumer is called
    Then it rejects with OASMockValidationError without calling the server
    */
    it.each<[string, unknown]>([
      ['null options', null],
      ['array options', []],
      ['fractional code', { code: 1000.5 }],
      ['non-string reason', { reason: 1 }],
      ['non-boolean abrupt', { abrupt: 'yes' }],
      ['unknown key with undefined value', { abrupt: true, typo: undefined }],
    ])('disconnectConsumer should reject %s', async (_name, options) => {
      const error = await captureRejection(() =>
        sdk.disconnectConsumer('conn-1', options as IDisconnectOptions)
      );

      expect(error).toBeInstanceOf(OASMockValidationError);
      expect(fetchHarness.calls).toHaveLength(0);
    });

    /*
    Scenario: Rejecting empty or non-string consumer list channel filters
    Given an empty, whitespace, or non-string channel filter
    When getConsumerList is called
    Then it rejects with OASMockValidationError without calling the server
    */
    it.each<[string, unknown]>([
      ['empty channel', ''],
      ['whitespace channel', '   '],
      ['number channel', 1],
    ])('getConsumerList should reject %s', async (_name, channel) => {
      const error = await captureRejection(() => sdk.getConsumerList(channel as string));

      expect(error).toBeInstanceOf(OASMockValidationError);
      expect(fetchHarness.calls).toHaveLength(0);
    });

    /*
    Scenario: Rejecting malformed getLastRequest options
    Given non-object options, unknown keys, invalid order, limit, or offset values
    When getLastRequest is called
    Then it rejects with OASMockValidationError without querying history
    */
    it.each<[string, unknown]>([
      ['null', null],
      ['array', []],
      ['unknown key', { unknown: 'value' }],
      ['invalid order', { order: 'newest' }],
      ['zero limit', { limit: 0 }],
      ['limit above max', { limit: 1001 }],
      ['negative offset', { offset: -1 }],
    ])('getLastRequest should reject %s options', async (_name, options) => {
      const error = await captureRejection(() =>
        sdk.getLastRequest(options as IGetRequestHistoryOptions)
      );

      expect(error).toBeInstanceOf(OASMockValidationError);
      expect(fetchHarness.calls).toHaveLength(0);
    });
  });

  describe('malformed server responses', () => {
    /*
    Scenario: Rejecting malformed request history response containers and items
    Given primitive responses, non-array data fields, or non-object history items
    When getRequestList is called
    Then it rejects with OASMockApiError instead of a raw TypeError
    */
    it.each<[string, unknown]>([
      ['null response', null],
      ['primitive response', 'oops'],
      ['non-array data', { data: {} }],
      ['null item', { data: [null] }],
      ['primitive item', { data: [42] }],
    ])('should reject %s', async (_name, response) => {
      fetchHarness.reply('GET', '/_mock/requests', response);

      await expect(sdk.getRequestList()).rejects.toBeInstanceOf(OASMockApiError);
    });

    /*
    Scenario: Rejecting malformed consumer response containers
    Given a primitive response or non-array consumers field
    When getConsumerList is called
    Then it rejects with OASMockApiError
    */
    it.each<[string, unknown]>([
      ['null response', null],
      ['primitive response', 'oops'],
      ['non-array consumers', { consumers: {} }],
    ])('should reject %s consumer list', async (_name, response) => {
      fetchHarness.reply('GET', '/_mock/async/consumers', response);

      await expect(sdk.getConsumerList()).rejects.toBeInstanceOf(OASMockApiError);
    });
  });
});
