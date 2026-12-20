/*
Scenario: Creating condition keys for runtime expressions
Given a condition type and value
When toConditionKey is called with valid type
Then returns properly formatted runtime expression string
*/

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HttpClient } from './client/http';
import { OASMockApiError, OASMockValidationError } from './errors';
import { MockSDK } from './mock-sdk';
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
} from './types';

interface StreamStub {
  url: string;
  wsFactory: unknown;
  onStreamError: unknown;
  onStreamDebug: unknown;
  subscribe: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
}

const {
  mockCreateHttpClient,
  mockExampleIdStore,
  mockManagementStream,
  mockAsyncChannel,
  streamInstances,
} = vi.hoisted(() => {
  const streamInstances: StreamStub[] = [];
  const mockManagementStream = vi.fn(function (
    this: unknown,
    url: string,
    wsFactory: unknown,
    onStreamError?: unknown,
    onStreamDebug?: unknown
  ) {
    const stream: StreamStub = {
      url,
      wsFactory,
      onStreamError,
      onStreamDebug,
      subscribe: vi.fn(() => vi.fn()),
      close: vi.fn(),
    };
    streamInstances.push(stream);
    return stream;
  });
  const mockAsyncChannel = vi.fn(function (
    this: unknown,
    sdk: unknown,
    channel: string,
    protocol: string
  ) {
    return {
      sdk,
      channel,
      protocol,
      onEvent: vi.fn(),
      onInterval: vi.fn(),
      onReply: vi.fn(),
      push: vi.fn(),
      getConsumerList: vi.fn(),
    };
  });
  return {
    mockCreateHttpClient: vi.fn(),
    mockExampleIdStore: vi.fn(),
    mockManagementStream,
    mockAsyncChannel,
    streamInstances,
  };
});

vi.mock('./client/http', () => ({
  createHttpClient: mockCreateHttpClient,
}));

vi.mock('./internal/example-id-store', () => ({
  ExampleIdStore: mockExampleIdStore,
}));

vi.mock('./async/mock-sdk-stream', () => ({
  ManagementStream: mockManagementStream,
}));

vi.mock('./async/mock-sdk-async-channel', () => ({
  MockSDKAsyncChannel: mockAsyncChannel,
}));

import { createHttpClient } from './client/http';

class ScopedCustomMockSDK extends MockSDK {
  protected override createScopeInstance(options?: IMockSDKOptions): ScopedCustomMockSDK {
    return this.buildScope(ScopedCustomMockSDK, options);
  }

  custom(): string {
    return 'custom';
  }
}

type DeleteResult = Awaited<ReturnType<HttpClient['deleteExample']>>;

interface IExampleIdStoreStub {
  snapshotIds: string[];
  snapshot: ReturnType<typeof vi.fn>;
  size: number;
  has: ReturnType<typeof vi.fn>;
  add: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
  removeMany: ReturnType<typeof vi.fn>;
  reset: ReturnType<typeof vi.fn>;
  [Symbol.iterator](): IterableIterator<string>;
}

function createExampleIdStoreStub(): IExampleIdStoreStub {
  const snapshotIds: string[] = [];
  const remove = vi.fn();
  const stub: IExampleIdStoreStub = {
    snapshotIds,
    snapshot: vi.fn(() => [...snapshotIds]),
    size: 0,
    has: vi.fn(),
    add: vi.fn(),
    remove,
    removeMany: vi.fn((ids: Iterable<string>) => {
      for (const id of ids) remove(id);
    }),
    reset: vi.fn(),
    [Symbol.iterator]: () => snapshotIds[Symbol.iterator](),
  };
  return stub;
}

function storeOf(sdk: MockSDK): IExampleIdStoreStub {
  return sdk.exampleIds as unknown as IExampleIdStoreStub;
}

describe('MockSDK', () => {
  const mockHttpClient: HttpClient = {
    createExample: vi.fn(),
    deleteExample: vi.fn(),
    getRequests: vi.fn(),
    listState: vi.fn(),
    getStateNamespace: vi.fn(),
    setStateValues: vi.fn(),
    clearStateNamespace: vi.fn(),
    clearAllState: vi.fn(),
    fireEvent: vi.fn(),
    postMessage: vi.fn(),
    listConsumers: vi.fn(),
    disconnectConsumer: vi.fn(),
  };

  beforeEach(() => {
    mockCreateHttpClient.mockClear();
    mockCreateHttpClient.mockReturnValue(mockHttpClient);
    mockManagementStream.mockClear();
    mockAsyncChannel.mockClear();
    streamInstances.length = 0;
    mockExampleIdStore.mockReset();
    mockExampleIdStore.mockImplementation(createExampleIdStoreStub);
    vi.mocked(mockHttpClient.createExample).mockClear();
    vi.mocked(mockHttpClient.deleteExample).mockClear();
    vi.mocked(mockHttpClient.getRequests).mockClear();
    vi.mocked(mockHttpClient.listState).mockClear();
    vi.mocked(mockHttpClient.getStateNamespace).mockClear();
    vi.mocked(mockHttpClient.setStateValues).mockClear();
    vi.mocked(mockHttpClient.clearStateNamespace).mockClear();
    vi.mocked(mockHttpClient.clearAllState).mockClear();
    vi.mocked(mockHttpClient.fireEvent).mockClear();
    vi.mocked(mockHttpClient.postMessage).mockClear();
    vi.mocked(mockHttpClient.listConsumers).mockClear();
    vi.mocked(mockHttpClient.disconnectConsumer).mockClear();
  });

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
    Scenario: Passing a base URL to the HTTP client factory
    Given a base URL without trailing slash
    When MockSDK constructor is called
    Then the raw base URL is delegated for HTTP client normalization
    */
    it('should delegate base URL normalization to the HTTP client factory', () => {
      new MockSDK('http://localhost:19191');
      expect(createHttpClient).toHaveBeenCalledWith('http://localhost:19191');
    });

    /*
    Scenario: Preserving a trailing-slash base URL for HTTP client normalization
    Given a base URL with trailing slash
    When MockSDK constructor is called
    Then the raw base URL is delegated unchanged for HTTP client normalization
    */
    it('should preserve a trailing slash until HTTP client normalization', () => {
      new MockSDK('http://localhost:19191/');
      expect(createHttpClient).toHaveBeenCalledWith('http://localhost:19191/');
    });

    /*
    Scenario: Creating SDK instance with a custom fetch
    Given a base URL and a custom fetch implementation
    When MockSDK constructor is called
    Then creates the HTTP client with that fetch
    */
    it('should pass a custom fetch to the http client', () => {
      const customFetch = vi.fn() as unknown as typeof fetch;

      new MockSDK('http://localhost:19191', { fetch: customFetch });

      expect(createHttpClient).toHaveBeenCalledWith('http://localhost:19191', {
        fetch: customFetch,
      });
    });

    /*
    Scenario: Constructing with null options
    Given null passed as the options argument from JavaScript
    When MockSDK is constructed
    Then no raw TypeError is thrown and defaults are used
    */
    it('should safely ignore null options', () => {
      expect(
        () => new MockSDK('http://localhost:19191', null as unknown as IMockSDKOptions)
      ).not.toThrow();
      expect(createHttpClient).toHaveBeenCalledWith('http://localhost:19191');
    });

    /*
    Scenario: Rejecting malformed constructor base URLs
    Given non-string, relative, non-HTTP, query, or hash base URLs
    When MockSDK is constructed
    Then it throws OASMockValidationError before creating an HTTP client
    */
    it.each<[string, unknown]>([
      ['non-string number', 123],
      ['empty string', ''],
      ['relative path', '/api'],
      ['protocol-relative URL', '//localhost:19191'],
      ['FTP URL', 'ftp://example.com'],
      ['query string', 'http://localhost:19191?x=1'],
      ['hash fragment', 'http://localhost:19191#frag'],
    ])('should reject %s base URL', (_name, baseUrl) => {
      expect(() => new MockSDK(baseUrl as string)).toThrow(OASMockValidationError);
      expect(createHttpClient).not.toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting malformed constructor options
    Given non-object options, unknown keys, or wrong field types
    When MockSDK is constructed
    Then it throws OASMockValidationError before creating an HTTP client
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
      expect(() => new MockSDK('http://localhost:19191', options as IMockSDKOptions)).toThrow(
        OASMockValidationError
      );
      expect(createHttpClient).not.toHaveBeenCalled();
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
      const sdk = new MockSDK('http://localhost:19191');
      const request = sdk.onRequest('/test', 'POST');
      expect(request).toBeDefined();
      expect(request.conditions.path).toBe('/test');
      expect(request.conditions.method).toBe('POST');
    });

    /*
    Scenario: Starting request builder without method
    Given a SDK instance and path '/test' without method
    When onRequest is called
    Then returns MockSDKRequest builder with path only and no local method default
    */
    it('should omit method when not supplied', () => {
      const sdk = new MockSDK('http://localhost:19191');
      const request = sdk.onRequest('/test');
      expect(request.conditions.method).toBeUndefined();
    });
  });

  describe('setExample', () => {
    /*
    Scenario: Setting mock example successfully
    Given valid request conditions and response data
    When setExample is called
    Then sends mapped request to HTTP client and returns example ID
    */
    it('should send example to http client and return ID', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      const mockResponse = { success: true, message: 'OK', id: 'example-123' };
      vi.mocked(mockHttpClient.createExample).mockResolvedValue(mockResponse);

      const conditions = { path: '/test', method: 'GET' as const };
      const responseData = { code: 200, body: { ok: true } };
      const result = await sdk.setExample(conditions, responseData);

      expect(mockHttpClient.createExample).toHaveBeenCalledOnce();
      const calledWith = vi.mocked(mockHttpClient.createExample).mock.calls[0]?.[0];
      expect(calledWith).toMatchObject({
        path: '/test',
        method: 'GET',
        response: { code: 200, body: { ok: true } },
      });
      expect(result).toBe('example-123');
    });

    /*
    Scenario: Setting mock example without code defaults to 200
    Given request conditions and response data without a code
    When setExample is called
    Then sends code 200 in the response payload to HTTP client
    */
    it('should send default code 200 when code omitted', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.createExample).mockResolvedValue({
        success: true,
        message: 'OK',
        id: 'example-123',
      });

      const conditions = { path: '/test' };
      await sdk.setExample(conditions, { body: { ok: true } });

      const calledWith = vi.mocked(mockHttpClient.createExample).mock.calls[0]?.[0];
      expect(calledWith?.response.code).toBe(200);
    });

    /*
    Scenario: Setting mock example with TTL
    Given request conditions and response data with ttl
    When setExample is called
    Then sends ttl in the request payload to HTTP client
    */
    it('should forward ttl to createExample payload', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      const mockResponse = { success: true, message: 'OK', id: 'example-123' };
      vi.mocked(mockHttpClient.createExample).mockResolvedValue(mockResponse);

      const conditions = { path: '/test' };
      const responseData = { code: 200, ttl: 60 };
      await sdk.setExample(conditions, responseData);

      const calledWith = vi.mocked(mockHttpClient.createExample).mock.calls[0]?.[0];
      expect(calledWith?.ttl).toBe(60);
    });

    /*
    Scenario: Resolving a string ttl to wire seconds
    Given response data with a duration-string ttl
    When setExample is called
    Then sends the resolved ttl in seconds to the HTTP client
    */
    it('should resolve string ttl to seconds', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.createExample).mockResolvedValue({
        success: true,
        message: 'OK',
        id: 'example-123',
      });

      await sdk.setExample({ path: '/test' }, { code: 200, ttl: '1m' });

      const calledWith = vi.mocked(mockHttpClient.createExample).mock.calls[0]?.[0];
      expect(calledWith?.ttl).toBe(60);
    });

    /*
    Scenario: Rejecting invalid ttl values
    Given request conditions and response data with negative or non-integer ttl
    When setExample is called
    Then throws a validation error without calling HTTP client
    */
    it.each<[number]>([[-1], [1.5]])('should throw error for invalid ttl %s', async (ttl) => {
      const sdk = new MockSDK('http://localhost:19191');

      const error = await sdk
        .setExample({ path: '/test' }, { code: 200, ttl })
        .catch((reason: unknown) => reason);

      expect(error).toBeInstanceOf(OASMockValidationError);
      expect((error as Error).message).toMatch(/Invalid duration|ttl must/);
      expect(mockHttpClient.createExample).not.toHaveBeenCalled();
    });

    /*
    Scenario: Setting mock example with server error
    Given request conditions and response data
    When HTTP client returns failure response
    Then setExample throws error with server message
    */
    it('should throw error when http client returns failure', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      const mockResponse = { success: false, message: 'Validation failed' };
      vi.mocked(mockHttpClient.createExample).mockResolvedValue(mockResponse);

      const conditions = { path: '/test' };
      const responseData = { code: 200 };

      const error = await sdk
        .setExample(conditions, responseData)
        .catch((reason: unknown) => reason);
      expect(error).toBeInstanceOf(OASMockApiError);
      expect(error).toMatchObject({
        message: 'Failed to set example: Validation failed',
        details: mockResponse,
      });
    });

    /*
    Scenario: Setting mock example returns success but missing ID
    Given request conditions and response data
    When HTTP client returns success but no ID
    Then setExample throws an OASMockApiError about the missing ID
    */
    it('should throw error when response success but missing ID', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      const mockResponse = { success: true, message: 'OK' };
      vi.mocked(mockHttpClient.createExample).mockResolvedValue(mockResponse);

      const conditions = { path: '/test' };
      const responseData = { code: 200 };

      const error = await sdk
        .setExample(conditions, responseData)
        .catch((reason: unknown) => reason);
      expect(error).toBeInstanceOf(OASMockApiError);
      expect(error).toMatchObject({
        message: 'Example created but no ID returned',
        details: mockResponse,
      });
    });

    /*
    Scenario: Setting mock example returns failure without message
    Given request conditions and response data
    When HTTP client returns failure response without message
    Then setExample throws error with default message
    */
    it('should throw error with default message when failure response missing message', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      const mockResponse = { success: false };
      vi.mocked(mockHttpClient.createExample).mockResolvedValue(mockResponse);

      const conditions = { path: '/test' };
      const responseData = { code: 200 };

      await expect(sdk.setExample(conditions, responseData)).rejects.toThrow(
        'Failed to set example: Unknown error'
      );
    });
  });

  describe('getRequestList', () => {
    /*
    Scenario: Retrieving filtered request history
    Given filter options with path and limit
    When getRequestList is called
    Then sends filter query to HTTP client and returns mapped items
    */
    it('should fetch request history with filters', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      const mockResponse = {
        data: [{ ts: 1234567890, url: '/test', method: 'GET', headers: {} }],
      };
      vi.mocked(mockHttpClient.getRequests).mockResolvedValue(mockResponse);

      const result = await sdk.getRequestList({ path: '/test', limit: 10 });

      expect(mockHttpClient.getRequests).toHaveBeenCalledWith({
        path: '/test',
        limit: 10,
      });
      expect(result).toEqual([{ ts: 1234567890, url: '/test', method: 'GET', headers: {} }]);
    });

    /*
    Scenario: Converting relative time filters to absolute timestamps
    Given filter options with relative time strings since '-10s' and till '+1h'
    When getRequestList is called
    Then converts relative times to absolute timestamps time_from and time_till
    */
    it('should convert since/till to time_from/time_till', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.getRequests).mockResolvedValue({ data: [] });

      await sdk.getRequestList({ since: '-10s', till: '+1h' });

      const calledWith = vi.mocked(mockHttpClient.getRequests).mock.calls[0]?.[0];
      expect(calledWith).toHaveProperty('time_from');
      expect(calledWith).toHaveProperty('time_till');
      expect(typeof calledWith?.time_from).toBe('number');
      expect(typeof calledWith?.time_till).toBe('number');
    });

    /*
    Scenario: Retrieving request history with empty response
    Given filter options
    When HTTP client returns undefined response
    Then getRequestList returns empty array
    */
    it('should return empty array when response is undefined', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.getRequests).mockResolvedValue(undefined);

      const result = await sdk.getRequestList({ path: '/test' });

      expect(result).toEqual([]);
    });

    /*
    Scenario: Retrieving request history with missing data field
    Given filter options
    When HTTP client returns response without data field
    Then getRequestList returns empty array
    */
    it('should return empty array when response.data is undefined', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.getRequests).mockResolvedValue({});

      const result = await sdk.getRequestList({ path: '/test' });

      expect(result).toEqual([]);
    });

    /*
    Scenario: Mapping sparse history items without inventing fields
    Given a history item with only a URL and another empty item
    When getRequestList is called
    Then only fields present on each generated item are included
    */
    it('should not invent omitted history fields', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.getRequests).mockResolvedValue({
        data: [{ url: '/only-url' }, {}],
      });

      const result = await sdk.getRequestList();

      expect(result).toEqual([{ url: '/only-url' }, {}]);
      expect(result[1]).not.toHaveProperty('ts');
      expect(result[1]).not.toHaveProperty('url');
      expect(result[1]).not.toHaveProperty('method');
      expect(result[1]).not.toHaveProperty('headers');
      expect(result[1]).not.toHaveProperty('body');
    });

    /*
    Scenario: Preserving a server null body in history items
    Given a history item with an explicit null body
    When getRequestList is called
    Then the body field is preserved as null
    */
    it('should preserve null history body', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.getRequests).mockResolvedValue({
        data: [{ url: '/ping', method: 'GET', body: null }],
      } as never);

      const result = await sdk.getRequestList();

      expect(result).toEqual([{ url: '/ping', method: 'GET', body: null }]);
      expect(result[0]).toHaveProperty('body', null);
    });

    /*
    Scenario: Rejecting malformed history metadata
    Given history items with invalid typed fields or invalid method, protocol, or direction values
    When getRequestList is called
    Then it throws an OASMockApiError carrying the malformed item as details
    */
    it.each<[string, Record<string, unknown>, string]>([
      ['method', { method: 'BAD' }, 'Invalid request history method: BAD'],
      ['protocol', { protocol: 'ftp' }, 'Invalid request history protocol: ftp'],
      ['direction', { direction: 'sideways' }, 'Invalid request history direction: sideways'],
      ['seq', { seq: '1' }, 'Invalid request history seq: expected a finite integer'],
      ['ts', { ts: 1.5 }, 'Invalid request history ts: expected a finite integer'],
      ['url', { url: 42 }, 'Invalid request history url: expected a string'],
      [
        'resolvedPath',
        { resolvedPath: ['/orders'] },
        'Invalid request history resolvedPath: expected a string',
      ],
      [
        'responseCode',
        { responseCode: '200' },
        'Invalid request history responseCode: expected a finite integer',
      ],
      ['delay', { delay: 2.5 }, 'Invalid request history delay: expected a finite integer'],
      [
        'headers object',
        { headers: 'accept' },
        'Invalid request history headers: expected an object of string or string-array values',
      ],
      [
        'header value',
        { headers: { accept: ['application/json', 1] } },
        'Invalid request history headers: expected an object of string or string-array values',
      ],
      [
        'body',
        { body: () => 'text' },
        'Invalid request history body: expected a string, finite number, boolean, array, object, or null',
      ],
    ])('should reject malformed history %s', async (_field, item, message) => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.getRequests).mockResolvedValue({ data: [item] as never });

      const error = await sdk.getRequestList().catch((reason: unknown) => reason);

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
      const sdk = new MockSDK('http://localhost:19191');
      const mockItem = { ts: 1234567890, url: '/test', method: 'GET', headers: {} };
      vi.mocked(mockHttpClient.getRequests).mockResolvedValue({ data: [mockItem, {}] });

      const result = await sdk.getLastRequest({ path: '/test' });

      expect(mockHttpClient.getRequests).toHaveBeenCalledWith({
        path: '/test',
        order: 'desc',
        limit: 1,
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
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.getRequests).mockResolvedValue({ data: [] });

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
      const sdk = new MockSDK('http://localhost:19191');
      const mockItem = { ts: 1234567890, url: '/test', method: 'GET', headers: {} };
      vi.mocked(mockHttpClient.getRequests).mockResolvedValue({ data: [mockItem] });

      const result = await sdk.getLastRequest({
        path: '/test',
        offset: 5,
        order: 'asc',
        limit: 10,
      });

      expect(mockHttpClient.getRequests).toHaveBeenCalledWith({
        path: '/test',
        order: 'desc',
        limit: 1,
      });
      expect(result).toEqual(mockItem);
    });
  });

  describe('success response semantics', () => {
    const responseCases: Array<[string, Record<string, unknown> | undefined, boolean]> = [
      ['success true', { success: true, id: 'ex-1' }, true],
      ['success false', { success: false }, false],
      ['success omitted', { id: 'ex-1' }, true],
      ['missing response', undefined, false],
    ];

    /*
    Scenario: Evaluating state set success responses
    Given the HTTP client returns responses with success true, false, omitted, or missing
    When sdk.state.set is called
    Then only explicit failure or a missing response rejects
    */
    it.each(responseCases)('should handle %s in state.set', async (_label, response, succeeds) => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.setStateValues).mockResolvedValue(response as never);

      const action = sdk.state.set({ a: 1 }, '/v1');
      if (succeeds) {
        await expect(action).resolves.toBeUndefined();
      } else {
        await expect(action).rejects.toThrow('Failed to set state');
      }
    });

    /*
    Scenario: Evaluating state namespace clear success responses
    Given the HTTP client returns responses with success true, false, omitted, or missing
    When sdk.state.clearNamespace is called
    Then only explicit failure or a missing response rejects
    */
    it.each(
      responseCases
    )('should handle %s in state.clearNamespace', async (_label, response, succeeds) => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.clearStateNamespace).mockResolvedValue(response as never);

      const action = sdk.state.clearNamespace('/v1');
      if (succeeds) {
        await expect(action).resolves.toBeUndefined();
      } else {
        await expect(action).rejects.toThrow('Failed to clear state namespace: /v1');
      }
    });

    /*
    Scenario: Evaluating clear-all state success responses
    Given the HTTP client returns responses with success true, false, omitted, or missing
    When sdk.state.clearAll is called
    Then only explicit failure or a missing response rejects
    */
    it.each(
      responseCases
    )('should handle %s in state.clearAll', async (_label, response, succeeds) => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.clearAllState).mockResolvedValue(response as never);

      const action = sdk.state.clearAll();
      if (succeeds) {
        await expect(action).resolves.toBeUndefined();
      } else {
        await expect(action).rejects.toThrow('Failed to clear all state');
      }
    });

    /*
    Scenario: Evaluating fire event success responses
    Given the HTTP client returns responses with success true, false, omitted, or missing
    When sdk.fireEvent is called
    Then only explicit failure or a missing response rejects
    */
    it.each(responseCases)('should handle %s in fireEvent', async (_label, response, succeeds) => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.fireEvent).mockResolvedValue(response as never);

      const action = sdk.fireEvent('user.created');
      if (succeeds) {
        await expect(action).resolves.toBeUndefined();
      } else {
        await expect(action).rejects.toThrow('Failed to fire event');
      }
    });

    /*
    Scenario: Evaluating push-to-channel success responses
    Given the HTTP client returns responses with success true, false, omitted, or missing
    When sdk.pushToChannel is called
    Then only explicit failure or a missing response rejects
    */
    it.each(
      responseCases
    )('should handle %s in pushToChannel', async (_label, response, succeeds) => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.postMessage).mockResolvedValue(response as never);

      const action = sdk.pushToChannel('/ch', { payload: {} });
      if (succeeds) {
        await expect(action).resolves.toBeUndefined();
      } else {
        await expect(action).rejects.toThrow('Failed to push message');
      }
    });

    /*
    Scenario: Evaluating disconnect consumer success responses
    Given the HTTP client returns responses with success true, false, omitted, or missing
    When sdk.disconnectConsumer is called
    Then only explicit failure or a missing response rejects
    */
    it.each(
      responseCases
    )('should handle %s in disconnectConsumer', async (_label, response, succeeds) => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.disconnectConsumer).mockResolvedValue(response as never);

      const action = sdk.disconnectConsumer('conn-1');
      if (succeeds) {
        await expect(action).resolves.toBeUndefined();
      } else {
        await expect(action).rejects.toThrow('Failed to disconnect consumer: conn-1');
      }
    });

    /*
    Scenario: Evaluating sync example creation success responses
    Given the HTTP client returns example responses with success true, false, omitted, or missing
    When sdk.setExample is called
    Then only explicit failure or a missing response rejects
    */
    it.each(responseCases)('should handle %s in setExample', async (_label, response, succeeds) => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.createExample).mockResolvedValue(response as never);

      const action = sdk.setExample({ path: '/test' }, { code: 200 });
      if (succeeds) {
        await expect(action).resolves.toBe('ex-1');
      } else {
        await expect(action).rejects.toThrow('Failed to set example: Unknown error');
      }
    });

    /*
    Scenario: Evaluating async example creation success responses
    Given the HTTP client returns example responses with success true, false, omitted, or missing
    When sdk.addAsyncExample is called
    Then only explicit failure or a missing response rejects
    */
    it.each(
      responseCases
    )('should handle %s in addAsyncExample', async (_label, response, succeeds) => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.createExample).mockResolvedValue(response as never);

      const action = sdk.addAsyncExample({ channel: '/ch', payload: {} });
      if (succeeds) {
        await expect(action).resolves.toBe('ex-1');
      } else {
        await expect(action).rejects.toThrow('Failed to set example: Unknown error');
      }
    });
  });

  describe('deleteExample', () => {
    /*
    Scenario: Deleting mock example successfully
    Given an example ID
    When deleteExample is called
    Then sends DELETE to http client
    */
    it('should send delete request to http client', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.deleteExample).mockResolvedValue({
        status: 200,
        error: undefined,
      });

      await sdk.deleteExample('example-1');

      expect(mockHttpClient.deleteExample).toHaveBeenCalledWith('example-1', undefined);
    });

    /*
    Scenario: Treating a 200 response as deletion success
    Given the server acknowledges deletion with a 200 status
    When deleteExample resolves
    Then the call succeeds and the ID is untracked
    */
    it('should treat a 200 response as success', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      const store = storeOf(sdk);
      vi.mocked(mockHttpClient.deleteExample).mockResolvedValue({
        status: 200,
        error: undefined,
      });

      await sdk.deleteExample('example-1');

      expect(store.remove).toHaveBeenCalledWith('example-1');
    });

    /*
    Scenario: Deleting mock example that fails
    Given an example ID
    When http client returns a failure status and payload
    Then deleteExample rejects with an OASMockApiError carrying status, details, and cause
    */
    it('should throw when delete fails', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      const store = storeOf(sdk);
      const error = { error: 'bad request' };
      vi.mocked(mockHttpClient.deleteExample).mockResolvedValue({
        status: 400,
        error,
      });

      const failure = await sdk.deleteExample('example-1').catch((reason: unknown) => reason);
      expect(failure).toBeInstanceOf(OASMockApiError);
      expect(failure).toMatchObject({
        message: 'Failed to delete example: example-1 (status 400)',
        status: 400,
        details: error,
        cause: error,
        exampleId: 'example-1',
      });
      expect(store.remove).not.toHaveBeenCalled();
    });

    /*
    Scenario: Deleting an example with no HTTP response status
    Given a transport error without a status
    When deleteExample is called
    Then it rejects with an OASMockApiError carrying the transport reason and error payload
    */
    it('should preserve the transport error reason when no status is available', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      const store = storeOf(sdk);
      const error = new Error('offline');
      vi.mocked(mockHttpClient.deleteExample).mockResolvedValue({
        status: undefined,
        error,
      } as unknown as DeleteResult);

      const failure = await sdk.deleteExample('example-1').catch((reason: unknown) => reason);
      expect(failure).toBeInstanceOf(OASMockApiError);
      expect(failure).toMatchObject({
        message: 'Failed to delete example: example-1: offline',
        status: undefined,
        details: error,
        cause: error,
      });
      expect(store.remove).not.toHaveBeenCalled();
    });

    /*
    Scenario: Deleting an example with no response and no reason
    Given a missing delete response with no error message
    When deleteExample is called
    Then it rejects with an unknown status and carries the error payload
    */
    it('should report unknown status when no response reason exists', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      const error = { status: 'unavailable' };
      vi.mocked(mockHttpClient.deleteExample).mockResolvedValue({
        status: undefined,
        error,
      } as unknown as DeleteResult);

      const failure = await sdk.deleteExample('example-1').catch((reason: unknown) => reason);
      expect(failure).toBeInstanceOf(OASMockApiError);
      expect(failure).toMatchObject({
        message: 'Failed to delete example: example-1 (status unknown)',
        details: error,
        cause: error,
      });
    });

    /*
    Scenario: Deleting an example when the transport rejects
    Given a rejected DELETE request
    When deleteExample is called
    Then it rejects with an ID-bearing OASMockApiError and keeps the ID tracked
    */
    it('should wrap a transport rejection with the example ID', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      const store = storeOf(sdk);
      const error = new Error('offline');
      vi.mocked(mockHttpClient.deleteExample).mockRejectedValue(error);

      const failure = await sdk.deleteExample('example-1').catch((reason: unknown) => reason);
      expect(failure).toBeInstanceOf(OASMockApiError);
      expect(failure).toMatchObject({
        message: 'Failed to delete example: example-1: offline',
        cause: error,
        exampleId: 'example-1',
      });
      expect(store.remove).not.toHaveBeenCalled();
    });

    /*
    Scenario: Deleting mock example without ID
    Given an empty example ID
    When deleteExample is called
    Then throws a validation error without calling http client
    */
    it('should throw when exampleId is empty', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      const store = storeOf(sdk);

      const failure = await sdk.deleteExample('').catch((reason: unknown) => reason);
      expect(failure).toBeInstanceOf(OASMockValidationError);
      expect(failure).toMatchObject({ message: 'Example ID is required' });
      expect(mockHttpClient.deleteExample).not.toHaveBeenCalled();
      expect(store.remove).not.toHaveBeenCalled();
    });

    /*
    Scenario: Treating an already-absent example as deleted
    Given a tracked example the server no longer knows
    When deleteExample returns 404
    Then the call resolves and the ID is untracked
    */
    it('should treat 404 as already deleted and untrack the ID', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      const store = storeOf(sdk);
      vi.mocked(mockHttpClient.deleteExample).mockResolvedValue({
        status: 404,
        error: { error: 'not found' },
      });

      await sdk.deleteExample('gone');

      expect(store.remove).toHaveBeenCalledWith('gone');
    });
  });

  describe('addAsyncExample validation', () => {
    /*
    Scenario: Normalizing async duration strings and reply drop
    Given an async reply request with duration strings and a drop kind
    When addAsyncExample is called
    Then the wire payload receives resolved milliseconds, seconds, and the drop
    */
    it('should normalize async duration strings and reply drop', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.createExample).mockResolvedValue({
        success: true,
        id: 'async-1',
      });

      await sdk.addAsyncExample({
        channel: '/ch',
        protocol: 'ws',
        conditions: { '{$request.body.id}': '1' },
        delay: '250ms',
        ttl: '1m',
        drop: 'reset',
        payload: { ok: true },
      });

      expect(mockHttpClient.createExample).toHaveBeenCalledWith({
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
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.createExample).mockResolvedValue({
        success: true,
        id: 'async-2',
      });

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

      expect(mockHttpClient.createExample).toHaveBeenCalledWith({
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
    Scenario: Rejecting invalid async delays
    Given a negative, fractional, over-bound, or unparseable delay
    When addAsyncExample is called
    Then it throws before sending to the HTTP client
    */
    it.each<[number | string]>([
      [-1],
      [1.5],
      [86_400_001],
      ['soon'],
    ])('should reject invalid async delay %s', async (delay) => {
      const sdk = new MockSDK('http://localhost:19191');

      await expect(sdk.addAsyncExample({ channel: '/ch', delay, payload: {} })).rejects.toThrow(
        /Invalid (delay|duration)/
      );
      expect(mockHttpClient.createExample).not.toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting invalid async ttl values
    Given a negative, fractional, sub-second, or unparseable ttl
    When addAsyncExample is called
    Then it throws before sending to the HTTP client
    */
    it.each<[number | string]>([
      [-1],
      [1.5],
      ['500ms'],
      ['soon'],
    ])('should reject invalid async ttl %s', async (ttl) => {
      const sdk = new MockSDK('http://localhost:19191');

      await expect(sdk.addAsyncExample({ channel: '/ch', ttl, payload: {} })).rejects.toThrow(
        /ttl must|Invalid duration/
      );
      expect(mockHttpClient.createExample).not.toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting invalid async intervals
    Given a zero, negative, or fractional interval
    When addAsyncExample is called
    Then it throws before sending to the HTTP client
    */
    it.each<[number]>([
      [0],
      [-1],
      [1.5],
    ])('should reject invalid async interval %s', async (interval) => {
      const sdk = new MockSDK('http://localhost:19191');

      await expect(sdk.addAsyncExample({ channel: '/ch', interval, payload: {} })).rejects.toThrow(
        'Invalid interval'
      );
      expect(mockHttpClient.createExample).not.toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting conditions on interval examples
    Given an interval request with non-empty conditions
    When addAsyncExample is called
    Then it throws because interval examples are single-trigger
    */
    it('should reject interval examples with conditions', async () => {
      const sdk = new MockSDK('http://localhost:19191');

      await expect(
        sdk.addAsyncExample({
          channel: '/ch',
          interval: 1000,
          conditions: { '{$event.name}': 'user.created' },
          payload: {},
        })
      ).rejects.toThrow('Interval examples are single-trigger and cannot have conditions');
      expect(mockHttpClient.createExample).not.toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting invalid drop kinds
    Given an unsupported drop value on a reply example
    When addAsyncExample is called
    Then it throws before sending to the HTTP client
    */
    it('should reject invalid async drop kind', async () => {
      const sdk = new MockSDK('http://localhost:19191');

      await expect(
        sdk.addAsyncExample({ channel: '/ch', drop: 'invalid' as 'reset', payload: {} })
      ).rejects.toThrow('Invalid drop kind');
      expect(mockHttpClient.createExample).not.toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting drop on emission examples
    Given an interval or event-context request with a drop kind
    When addAsyncExample is called
    Then it throws because drop is only valid for reply/response examples
    */
    it.each<[string, { interval?: number; conditions?: Record<string, unknown> }]>([
      ['interval', { interval: 1000 }],
      ['event-context', { conditions: { '{$event.name}': 'user.created' } }],
    ])('should reject drop on %s examples', async (_name, trigger) => {
      const sdk = new MockSDK('http://localhost:19191');

      await expect(
        sdk.addAsyncExample({ channel: '/ch', ...trigger, drop: 'reset', payload: {} })
      ).rejects.toThrow('drop is valid only for reply/response examples');
      expect(mockHttpClient.createExample).not.toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting invalid async conditions
    Given mixed, protocol-invalid, identity-invalid, or contextless conditions
    When addAsyncExample is called
    Then it throws before sending to the HTTP client
    */
    it.each<[string, Record<string, unknown>, 'ws' | 'http', string]>([
      [
        'mixed event and reply contexts',
        { '{$event.name}': 'user.created', '{$request.body.id}': '1' },
        'ws',
        'Event examples cannot mix reply contexts',
      ],
      [
        'event connection conditions on HTTP',
        { '{$event.name}': 'user.created', '{$connection.id}': 'conn-1' },
        'http',
        'Connection conditions ({$connection.*}) are not supported on HTTP targets',
      ],
      [
        'reply connection conditions on HTTP',
        { '{$request.body.id}': '1', '{$connection.id}': 'conn-1' },
        'http',
        'Connection conditions ({$connection.*}) are not supported on HTTP targets',
      ],
      [
        'invalid event identity value',
        { '{$event.name}': 123 },
        'ws',
        'Event identity condition {$event.name} must be a non-empty literal string',
      ],
      [
        'literal-only reply conditions',
        { static: 'value' },
        'ws',
        'Reply conditions must reference a reply context',
      ],
      [
        'templated event identity',
        { '{$event.name}': 'order-{$state.tenant}' },
        'ws',
        'Event name must be a literal string without {$...} templates',
      ],
    ])('should reject %s', async (_name, conditions, protocol, message) => {
      const sdk = new MockSDK('http://localhost:19191');

      await expect(
        sdk.addAsyncExample({ channel: '/ch', protocol, conditions, payload: {} })
      ).rejects.toThrow(message);
      expect(mockHttpClient.createExample).not.toHaveBeenCalled();
    });
  });

  describe('exampleIds', () => {
    /*
    Scenario: Tracking IDs created through setExample
    Given a successful example creation
    When setExample resolves
    Then the returned ID is added to the ledger
    */
    it('should track created example IDs', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      const store = storeOf(sdk);
      vi.mocked(mockHttpClient.createExample).mockResolvedValue({
        success: true,
        id: 'example-1',
      });

      await sdk.setExample({ path: '/test' }, { code: 200 });

      expect(store.add).toHaveBeenCalledWith('example-1');
    });

    /*
    Scenario: Tracking IDs created through addAsyncExample
    Given a successful async example creation
    When addAsyncExample resolves
    Then the returned ID is added to the ledger
    */
    it('should track async example IDs', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      const store = storeOf(sdk);
      vi.mocked(mockHttpClient.createExample).mockResolvedValue({
        success: true,
        id: 'async-1',
      });

      await sdk.addAsyncExample({ channel: '/ch', payload: { ok: true } });

      expect(store.add).toHaveBeenCalledWith('async-1');
    });

    /*
    Scenario: Disabling automatic tracking
    Given an SDK constructed with trackExamples false
    When an example is created
    Then the ledger is not touched
    */
    it('should not track when trackExamples is false', async () => {
      const sdk = new MockSDK('http://localhost:19191', { trackExamples: false });
      const store = storeOf(sdk);
      vi.mocked(mockHttpClient.createExample).mockResolvedValue({
        success: true,
        id: 'example-1',
      });

      await sdk.setExample({ path: '/test' }, { code: 200 });

      expect(store.add).not.toHaveBeenCalled();
    });

    /*
    Scenario: Disabling tracking for async examples
    Given an SDK constructed with trackExamples false
    When an async example is created
    Then the ledger is not touched
    */
    it('should not track async examples when disabled', async () => {
      const sdk = new MockSDK('http://localhost:19191', { trackExamples: false });
      const store = storeOf(sdk);
      vi.mocked(mockHttpClient.createExample).mockResolvedValue({
        success: true,
        id: 'async-1',
      });

      await sdk.addAsyncExample({ channel: '/ch', payload: { ok: true } });

      expect(store.add).not.toHaveBeenCalled();
    });

    /*
    Scenario: Not tracking a failed creation
    Given a failing example creation
    When setExample rejects
    Then no ID is added to the ledger
    */
    it('should not track failed creations', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      const store = storeOf(sdk);
      vi.mocked(mockHttpClient.createExample).mockResolvedValue({
        success: false,
        message: 'fail',
      });

      await expect(sdk.setExample({ path: '/test' }, { code: 200 })).rejects.toThrow();
      expect(store.add).not.toHaveBeenCalled();
    });

    /*
    Scenario: Exposing the client-based ledger
    Given an SDK instance
    When exampleIds is accessed
    Then it returns the ledger created for this instance
    */
    it('should expose the ledger instance', () => {
      const sdk = new MockSDK('http://localhost:19191');

      expect(sdk.exampleIds).toBe(storeOf(sdk));
      expect(mockExampleIdStore).toHaveBeenCalledTimes(1);
    });
  });

  describe('createScope', () => {
    /*
    Scenario: Sharing the transport while isolating ledgers
    Given a parent SDK
    When a scope is created
    Then the HTTP client is created once and each client has its own ledger
    */
    it('should share the transport and isolate ledgers', () => {
      const sdk = new MockSDK('http://localhost:19191');
      const scope = sdk.createScope();

      expect(createHttpClient).toHaveBeenCalledTimes(1);
      expect(mockExampleIdStore).toHaveBeenCalledTimes(2);
      expect(scope.exampleIds).not.toBe(sdk.exampleIds);
    });

    /*
    Scenario: Inheriting and overriding trackExamples
    Given a parent with tracking disabled
    When a scope overrides tracking on
    Then only the scope tracks created IDs
    */
    it('should inherit and override trackExamples', async () => {
      const sdk = new MockSDK('http://localhost:19191', { trackExamples: false });
      const trackedScope = sdk.createScope({ trackExamples: true });
      const rootStore = storeOf(sdk);
      const scopeStore = storeOf(trackedScope);
      vi.mocked(mockHttpClient.createExample).mockResolvedValue({
        success: true,
        id: 'example-1',
      });

      await sdk.setExample({ path: '/test' }, { code: 200 });
      await trackedScope.setExample({ path: '/test' }, { code: 200 });

      expect(rootStore.add).not.toHaveBeenCalled();
      expect(scopeStore.add).toHaveBeenCalledWith('example-1');
    });

    /*
    Scenario: Inheriting the WebSocket factory
    Given a parent SDK with a custom wsFactory
    When the scope subscribes to the management stream
    Then the scope constructs its stream with the inherited factory
    */
    it('should inherit the WebSocket factory', () => {
      const wsFactory = vi.fn();
      const sdk = new MockSDK('https://example.com', { wsFactory });
      const scope = sdk.createScope();

      const off = scope.on('push', () => {});

      expect(streamInstances).toHaveLength(1);
      expect(streamInstances[0]?.wsFactory).toBe(wsFactory);
      expect(streamInstances[0]?.subscribe).toHaveBeenCalledWith(
        { types: ['push'] },
        expect.any(Function)
      );
      off();
    });

    /*
    Scenario: Using the consumer facade on a scope
    Given a created scope
    When asyncConsumers.getList is called
    Then the shared transport is used
    */
    it('should expose the asyncConsumers facade on scopes', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      const scope = sdk.createScope();
      vi.mocked(mockHttpClient.listConsumers).mockResolvedValue({ consumers: [] });

      await scope.asyncConsumers.getList();

      expect(mockHttpClient.listConsumers).toHaveBeenCalled();
    });

    /*
    Scenario: Creating a base scope from a subclass
    Given a MockSDK subclass with extra behavior
    When createScope is called
    Then the scope is a base MockSDK over the shared context
    */
    it('should create a base scope from a subclass', () => {
      class CustomMockSDK extends MockSDK {
        custom(): string {
          return 'custom';
        }
      }

      const scope = new CustomMockSDK('http://localhost:19191').createScope();

      expect(scope).toBeInstanceOf(MockSDK);
      expect(scope).not.toBeInstanceOf(CustomMockSDK);
      expect(createHttpClient).toHaveBeenCalledTimes(1);
    });

    /*
    Scenario: Creating a typed scope from a subclass override
    Given a subclass overriding createScopeInstance with buildScope
    When createScope is called
    Then the scope has the subclass type, shares transport, and isolates its ledger
    */
    it('should build a typed scope via buildScope', () => {
      const sdk = new ScopedCustomMockSDK('http://localhost:19191');

      const scope = sdk.createScope();

      expect(scope).toBeInstanceOf(ScopedCustomMockSDK);
      expect((scope as ScopedCustomMockSDK).custom()).toBe('custom');
      expect(createHttpClient).toHaveBeenCalledTimes(1);
      expect(scope.exampleIds).not.toBe(sdk.exampleIds);
    });

    /*
    Scenario: Constructing an unrelated client during a scope construction
    Given a subclass that creates another MockSDK before calling super
    When createScope builds the typed scope from inherited options
    Then the unrelated client uses root defaults and the scope still inherits the parent context
    */
    it('should isolate nested constructions from the scope context', () => {
      class ReentrantScopedMockSDK extends MockSDK {
        readonly unrelated: MockSDK;

        constructor(baseUrl: string, options?: IMockSDKOptions) {
          const unrelated = new MockSDK(baseUrl);
          super(baseUrl, options);
          this.unrelated = unrelated;
        }

        protected override createScopeInstance(options?: IMockSDKOptions): ReentrantScopedMockSDK {
          return this.buildScope(ReentrantScopedMockSDK, options);
        }
      }

      const wsFactory = vi.fn();
      const sdk = new ReentrantScopedMockSDK('https://example.com', { wsFactory });
      streamInstances.length = 0;
      const scope = sdk.createScope() as ReentrantScopedMockSDK;

      const offScope = scope.on('push', () => {});
      const offUnrelated = scope.unrelated.on('push', () => {});

      expect(scope).toBeInstanceOf(ReentrantScopedMockSDK);
      expect(streamInstances).toHaveLength(2);
      expect(streamInstances[0]?.wsFactory).toBe(wsFactory);
      expect(streamInstances[1]?.wsFactory).not.toBe(wsFactory);
      offScope();
      offUnrelated();
    });

    /*
    Scenario: Giving a scope its own fetch implementation
    Given a parent SDK with a custom fetch
    When a scope is created with a different fetch
    Then the scope gets a new HTTP client configured with its fetch
    */
    it('should create a new HTTP client when a scope supplies a different fetch', () => {
      const parentFetch = vi.fn() as unknown as typeof fetch;
      const scopeFetch = vi.fn() as unknown as typeof fetch;
      const sdk = new MockSDK('http://localhost:19191', { fetch: parentFetch });

      sdk.createScope({ fetch: scopeFetch });

      expect(createHttpClient).toHaveBeenNthCalledWith(1, 'http://localhost:19191', {
        fetch: parentFetch,
      });
      expect(createHttpClient).toHaveBeenNthCalledWith(2, 'http://localhost:19191', {
        fetch: scopeFetch,
      });
    });

    /*
    Scenario: Disabling an inherited fetch with an explicit undefined
    Given a parent SDK with a custom fetch
    When a scope is created with fetch explicitly undefined
    Then the scope gets a new HTTP client without a fetch override
    */
    it('should disable an inherited fetch when scope passes undefined explicitly', () => {
      const parentFetch = vi.fn() as unknown as typeof fetch;
      const sdk = new MockSDK('http://localhost:19191', { fetch: parentFetch });

      sdk.createScope({ fetch: undefined });

      expect(createHttpClient).toHaveBeenNthCalledWith(1, 'http://localhost:19191', {
        fetch: parentFetch,
      });
      expect(createHttpClient).toHaveBeenNthCalledWith(2, 'http://localhost:19191');
      expect(createHttpClient).toHaveBeenCalledTimes(2);
    });

    /*
    Scenario: Sharing the parent HTTP client when both fetches are undefined
    Given a parent SDK without a custom fetch
    When a scope explicitly supplies an undefined fetch
    Then the parent HTTP client is shared without creating another
    */
    it('should share the parent client when both fetches are undefined', () => {
      const sdk = new MockSDK('http://localhost:19191');

      sdk.createScope({ fetch: undefined });

      expect(createHttpClient).toHaveBeenCalledTimes(1);
    });

    /*
    Scenario: Creating a scope with null options
    Given null passed as scope options from JavaScript
    When createScope is called
    Then no raw TypeError is thrown and the scope inherits defaults
    */
    it('should safely ignore null scope options', () => {
      const sdk = new MockSDK('http://localhost:19191');

      expect(() => sdk.createScope(null as unknown as IMockSDKOptions)).not.toThrow();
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
      const sdk = new MockSDK('http://localhost:19191');

      expect(() => sdk.createScope(options as IMockSDKOptions)).toThrow(OASMockValidationError);
      expect(createHttpClient).toHaveBeenCalledTimes(1);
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
      const sdk = new MockSDK('http://localhost:19191');
      const store = storeOf(sdk);
      store.snapshotIds.push('a', 'b');
      vi.mocked(mockHttpClient.deleteExample).mockResolvedValue({
        status: 200,
        error: undefined,
      });

      const result = await sdk.clearExamples();

      expect(mockHttpClient.deleteExample).toHaveBeenCalledTimes(2);
      expect(mockHttpClient.deleteExample).toHaveBeenCalledWith('a', expect.any(AbortSignal));
      expect(mockHttpClient.deleteExample).toHaveBeenCalledWith('b', expect.any(AbortSignal));
      expect(result).toEqual({ deleted: ['a', 'b'] });
      expect(store.remove).toHaveBeenCalledWith('a');
      expect(store.remove).toHaveBeenCalledWith('b');
    });

    /*
    Scenario: Keeping failed IDs tracked
    Given one tracked ID whose delete rejects
    When clearExamples runs
    Then it rejects with an ID-bearing error and the ID stays in the ledger
    */
    it('should reject on failure and keep the failed ID tracked', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      const store = storeOf(sdk);
      store.snapshotIds.push('bad');
      const error = new Error('network');
      vi.mocked(mockHttpClient.deleteExample).mockRejectedValue(error);

      const reason = await sdk.clearExamples().catch((item: unknown) => item);
      const [failure] = (reason as AggregateError).errors;

      expect(reason).toBeInstanceOf(AggregateError);
      expect(failure).toBeInstanceOf(OASMockApiError);
      expect(failure).toMatchObject({
        message: 'Failed to delete example: bad: network',
        cause: error,
        exampleId: 'bad',
      });
      expect(store.remove).not.toHaveBeenCalled();
    });

    /*
    Scenario: Retrying a previously failed ID
    Given a cleanup that failed once
    When clearExamples runs again after the server recovers
    Then the still-tracked ID is deleted and the ledger is emptied
    */
    it('should retry an ID that failed a previous cleanup', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      const store = storeOf(sdk);
      store.snapshotIds.push('flaky');
      vi.mocked(mockHttpClient.deleteExample).mockRejectedValueOnce(new Error('network'));

      await expect(sdk.clearExamples()).rejects.toBeInstanceOf(AggregateError);
      expect(store.remove).not.toHaveBeenCalled();

      vi.mocked(mockHttpClient.deleteExample).mockResolvedValue({
        status: 200,
        error: undefined,
      });
      const result = await sdk.clearExamples();

      expect(result).toEqual({ deleted: ['flaky'] });
      expect(store.remove).toHaveBeenCalledWith('flaky');
    });

    /*
    Scenario: Clearing an empty ledger
    Given no tracked IDs
    When clearExamples runs
    Then no requests are made and the result is empty
    */
    it('should handle an empty ledger', async () => {
      const sdk = new MockSDK('http://localhost:19191');

      const result = await sdk.clearExamples();

      expect(mockHttpClient.deleteExample).not.toHaveBeenCalled();
      expect(result).toEqual({ deleted: [] });
    });

    /*
    Scenario: Keeping IDs added while cleanup is in flight
    Given a cleanup awaiting a successful delete
    When a new ID is added before the delete settles
    Then the delete succeeds and the new ID is not part of the snapshot
    */
    it('should keep IDs added during cleanup', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      const store = storeOf(sdk);
      store.snapshotIds.push('a');

      let resolveDelete = () => {};
      vi.mocked(mockHttpClient.deleteExample).mockImplementation(
        () =>
          new Promise<DeleteResult>((resolve) => {
            resolveDelete = () => resolve({ status: 200, error: undefined });
          })
      );

      const cleanup = sdk.clearExamples();
      store.snapshotIds.push('late');
      resolveDelete();
      const result = await cleanup;

      expect(result).toEqual({ deleted: ['a'] });
      expect(store.remove).toHaveBeenCalledWith('a');
      expect(store.remove).not.toHaveBeenCalledWith('late');
    });

    /*
    Scenario: Respecting the batch size limit
    Given three tracked IDs and a batchSize of two
    When clearExamples runs
    Then only two deletes are in flight before the next batch starts
    */
    it('should respect the batch size limit', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      storeOf(sdk).snapshotIds.push('a', 'b', 'c');
      const resolvers: Array<() => void> = [];
      vi.mocked(mockHttpClient.deleteExample).mockImplementation(
        () =>
          new Promise<DeleteResult>((resolve) => {
            resolvers.push(() => resolve({ status: 200, error: undefined }));
          })
      );

      const cleanup = sdk.clearExamples({ batchSize: 2 });
      expect(mockHttpClient.deleteExample).toHaveBeenCalledTimes(2);

      resolvers[0]?.();
      resolvers[1]?.();
      await vi.waitFor(() => expect(mockHttpClient.deleteExample).toHaveBeenCalledTimes(3));

      resolvers[2]?.();
      const result = await cleanup;

      expect(result).toEqual({ deleted: ['a', 'b', 'c'] });
    });

    /*
    Scenario: Accepting the deprecated concurrency alias
    Given a tracked ID
    When clearExamples runs with only the deprecated concurrency option
    Then it deletes the tracked example
    */
    it('should accept the deprecated concurrency alias', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      const store = storeOf(sdk);
      store.snapshotIds.push('a');
      vi.mocked(mockHttpClient.deleteExample).mockResolvedValue({
        status: 200,
        error: undefined,
      });

      await expect(sdk.clearExamples({ concurrency: 1 })).resolves.toEqual({ deleted: ['a'] });
      expect(store.remove).toHaveBeenCalledWith('a');
    });

    /*
    Scenario: Timing out a hung delete
    Given a delete that never resolves
    When clearExamples runs with a short numeric or duration-string timeout
    Then the delete is aborted, cleanup rejects, and the ID stays tracked
    */
    it.each([10, '10ms'] as const)('should time out a hung delete with %s', async (timeout) => {
      const sdk = new MockSDK('http://localhost:19191');
      const store = storeOf(sdk);
      store.snapshotIds.push('hung');
      vi.mocked(mockHttpClient.deleteExample).mockImplementation(
        (_id, signal) =>
          new Promise<DeleteResult>((_resolve, reject) => {
            signal?.addEventListener('abort', () => reject(new Error('aborted')));
          })
      );

      const reason = await sdk.clearExamples({ timeout }).catch((item: unknown) => item);

      expect(reason).toBeInstanceOf(AggregateError);
      expect((reason as AggregateError).errors[0] as Error).toBeInstanceOf(OASMockApiError);
      expect(((reason as AggregateError).errors[0] as Error).message).toBe(
        'Failed to delete example: hung (timed out after 10ms)'
      );
      expect(store.remove).not.toHaveBeenCalled();
    });

    /*
    Scenario: Keeping only failed IDs after mixed cleanup outcomes
    Given one deletable and one failing example
    When clearExamples runs
    Then it rejects, removes the deleted ID, and keeps the failed one
    */
    it('should reject mixed cleanup outcomes after all attempts', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      const store = storeOf(sdk);
      store.snapshotIds.push('ok', 'bad');
      vi.mocked(mockHttpClient.deleteExample).mockImplementation((id) =>
        id === 'bad'
          ? Promise.reject(new Error('boom'))
          : Promise.resolve({ status: 200, error: undefined })
      );

      const reason = await sdk.clearExamples({ batchSize: 1 }).catch((item: unknown) => item);

      expect(reason).toBeInstanceOf(AggregateError);
      expect(((reason as AggregateError).errors[0] as Error).message).toBe(
        'Failed to delete example: bad: boom'
      );
      expect(mockHttpClient.deleteExample).toHaveBeenCalledTimes(2);
      expect(store.remove).toHaveBeenCalledWith('ok');
      expect(store.remove).not.toHaveBeenCalledWith('bad');
    });

    /*
    Scenario: Normalizing a non-Error rejection reason
    Given a delete that rejects with a plain string
    When clearExamples runs
    Then the AggregateError carries an ID-bearing Error and the ID stays tracked
    */
    it('should normalize non-Error rejections', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      const store = storeOf(sdk);
      store.snapshotIds.push('bad');
      vi.mocked(mockHttpClient.deleteExample).mockRejectedValue('network down');

      const reason = await sdk.clearExamples().catch((item: unknown) => item);
      const [failure] = (reason as AggregateError).errors;

      expect(failure).toBeInstanceOf(OASMockApiError);
      expect((failure as Error).message).toBe('Failed to delete example: bad: network down');
      expect((failure as Error).cause).toBe('network down');
      expect(store.remove).not.toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting invalid cleanup options
    Given a non-positive or malformed batchSize or timeout, or both batchSize and concurrency
    When clearExamples runs
    Then it rejects without issuing any delete and keeps the ledger intact
    */
    it.each<[string, IClearExamplesOptions, string]>([
      ['zero batchSize', { batchSize: 0 }, 'batchSize must be a positive integer'],
      ['fractional batchSize', { batchSize: 1.5 }, 'batchSize must be a positive integer'],
      ['zero deprecated concurrency', { concurrency: 0 }, 'batchSize must be a positive integer'],
      [
        'both batchSize and concurrency',
        { batchSize: 2, concurrency: 2 },
        'batchSize and deprecated concurrency are aliases',
      ],
      ['zero timeout', { timeout: 0 }, 'timeout must be a positive integer'],
      ['zero duration', { timeout: '0ms' }, 'timeout must be a positive integer'],
      ['malformed duration', { timeout: 'soon' }, 'Invalid duration: soon'],
      ['numeric timeout over max', { timeout: 2_147_483_648 }, 'timeout must not exceed'],
      ['string timeout over max', { timeout: '2147483648ms' }, 'timeout must not exceed'],
    ])('should reject %s', async (_name, options, message) => {
      const sdk = new MockSDK('http://localhost:19191');
      const store = storeOf(sdk);
      store.snapshotIds.push('kept');

      const error = await sdk.clearExamples(options).catch((reason: unknown) => reason);
      expect(error).toBeInstanceOf(OASMockValidationError);
      expect((error as Error).message).toContain(message);
      expect(mockHttpClient.deleteExample).not.toHaveBeenCalled();
      expect(store.remove).not.toHaveBeenCalled();
    });

    /*
    Scenario: Accepting the maximum setTimeout-safe timeout
    Given numeric and duration-string timeouts equal to MAX_TIMER_MS
    When clearExamples runs
    Then the delete succeeds with the maximum timeout accepted
    */
    it.each([
      2_147_483_647,
      '2147483647ms',
    ] as const)('should accept timeout %s', async (timeout) => {
      const sdk = new MockSDK('http://localhost:19191');
      storeOf(sdk).snapshotIds.push('a');
      vi.mocked(mockHttpClient.deleteExample).mockResolvedValue({
        status: 200,
        error: undefined,
      });

      const result = await sdk.clearExamples({ timeout });

      expect(result).toEqual({ deleted: ['a'] });
    });

    /*
    Scenario: Rejecting non-object clearExamples options
    Given null, array, string, or number options from JavaScript
    When clearExamples runs
    Then it rejects with OASMockValidationError instead of a raw TypeError
    */
    it.each([
      ['null', null],
      ['array', []],
      ['string', 'options'],
      ['number', 1],
    ])('should reject %s options', async (_name, options) => {
      const sdk = new MockSDK('http://localhost:19191');

      const error = await sdk
        .clearExamples(options as unknown as IClearExamplesOptions)
        .catch((reason: unknown) => reason);

      expect(error).toBeInstanceOf(OASMockValidationError);
      expect(mockHttpClient.deleteExample).not.toHaveBeenCalled();
    });
  });

  describe('runInScope', () => {
    class CleanupErrorMockSDK extends MockSDK {
      constructor(
        baseUrl: string,
        readonly cleanupError: unknown,
        options?: IMockSDKOptions
      ) {
        super(baseUrl, options);
      }

      protected override createScopeInstance(options?: IMockSDKOptions): MockSDK {
        const scope = super.createScopeInstance(options);
        vi.spyOn(scope, 'clearExamples').mockRejectedValue(this.cleanupError);
        return scope;
      }
    }

    /*
    Scenario: Running a successful scenario in a scope
    Given a scenario that tracks an example and opens a management stream
    When runInScope completes
    Then it returns the result, clears scoped examples, and closes scoped streams
    */
    it('should run the scenario, clear examples, close streams, and return the result', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.deleteExample).mockResolvedValue({
        status: 200,
        error: undefined,
      });

      const result = await sdk.runInScope(async (scope) => {
        storeOf(scope).snapshotIds.push('scoped');
        scope.onType('push', () => {});
        return 42;
      });

      expect(result).toBe(42);
      expect(mockHttpClient.deleteExample).toHaveBeenCalledWith('scoped', expect.any(AbortSignal));
      expect(streamInstances).toHaveLength(1);
      expect(streamInstances[0]?.close).toHaveBeenCalledTimes(1);
    });

    /*
    Scenario: Enabling example tracking inside a scenario scope
    Given a root SDK constructed with trackExamples false
    When runInScope creates an example through the scope
    Then only the scope tracks the ID and cleanup deletes it
    */
    it('should track and clean up scoped examples when the root disables tracking', async () => {
      const sdk = new MockSDK('http://localhost:19191', { trackExamples: false });
      const rootStore = storeOf(sdk);
      let scopeStore: IExampleIdStoreStub | undefined;
      vi.mocked(mockHttpClient.createExample).mockResolvedValue({
        success: true,
        id: 'scoped-1',
      });
      vi.mocked(mockHttpClient.deleteExample).mockResolvedValue({
        status: 200,
        error: undefined,
      });

      await sdk.runInScope(async (scope) => {
        scopeStore = storeOf(scope);
        scopeStore.add.mockImplementation((id: string) => {
          scopeStore?.snapshotIds.push(id);
          return scopeStore;
        });
        await scope.setExample({ path: '/test' }, { code: 200 });
      });

      expect(rootStore.add).not.toHaveBeenCalled();
      expect(scopeStore?.add).toHaveBeenCalledWith('scoped-1');
      expect(mockHttpClient.deleteExample).toHaveBeenCalledWith(
        'scoped-1',
        expect.any(AbortSignal)
      );
    });

    /*
    Scenario: Rethrowing a scenario error after cleanup
    Given a scenario that throws after tracking an example
    When runInScope runs
    Then cleanup still deletes the example and the original scenario error is rethrown
    */
    it('should rethrow the scenario error after running cleanup', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      const scenarioError = new Error('scenario failed');
      vi.mocked(mockHttpClient.deleteExample).mockResolvedValue({
        status: 200,
        error: undefined,
      });

      const outcome = await sdk
        .runInScope((scope) => {
          storeOf(scope).snapshotIds.push('tracked');
          throw scenarioError;
        })
        .catch((reason: unknown) => reason);

      expect(outcome).toBe(scenarioError);
      expect(mockHttpClient.deleteExample).toHaveBeenCalledWith('tracked', expect.any(AbortSignal));
    });

    /*
    Scenario: Throwing a cleanup error when the scenario succeeds
    Given a scope whose clearExamples rejects and a scenario that opens a stream
    When runInScope runs
    Then the cleanup error is thrown and the scoped stream is still closed
    */
    it('should throw the cleanup error and still close streams', async () => {
      const cleanupError = new Error('cleanup failed');
      const sdk = new CleanupErrorMockSDK('http://localhost:19191', cleanupError);

      const outcome = await sdk
        .runInScope((scope) => {
          scope.onType('push', () => {});
          return 'ok';
        })
        .catch((reason: unknown) => reason);

      expect(outcome).toBe(cleanupError);
      expect(streamInstances).toHaveLength(1);
      expect(streamInstances[0]?.close).toHaveBeenCalledTimes(1);
    });

    /*
    Scenario: Combining scenario and cleanup errors
    Given a scenario that throws and a scope whose clearExamples rejects
    When runInScope runs
    Then it rejects with an AggregateError containing both errors
    */
    it('should throw an AggregateError containing scenario and cleanup errors', async () => {
      const scenarioError = new Error('scenario failed');
      const cleanupError = new Error('cleanup failed');
      const sdk = new CleanupErrorMockSDK('http://localhost:19191', cleanupError);

      const outcome = await sdk
        .runInScope(() => {
          throw scenarioError;
        })
        .catch((reason: unknown) => reason);

      expect(outcome).toBeInstanceOf(AggregateError);
      expect((outcome as AggregateError).errors).toEqual([scenarioError, cleanupError]);
    });
  });
  describe('fireEvent', () => {
    /*
    Scenario: Firing global event by default
    Given an event name with payload
    When fireEvent is called without global
    Then sends global true request to http client
    */
    it('should default global to true', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.fireEvent).mockResolvedValue({ success: true });

      await sdk.fireEvent('user.created', { payload: { userId: '42' } });

      expect(mockHttpClient.fireEvent).toHaveBeenCalledWith({
        name: 'user.created',
        payload: { userId: '42' },
        global: true,
      });
    });

    /*
    Scenario: Firing event with explicit options
    Given an event name with payload, delay, and global
    When fireEvent is called with explicit options
    Then sends parsed delay milliseconds and explicit global
    */
    it('should honor explicit options and parse delay', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.fireEvent).mockResolvedValue({ success: true });

      await sdk.fireEvent('user.created', { payload: { n: 1 }, delay: '500ms', global: false });

      expect(mockHttpClient.fireEvent).toHaveBeenCalledWith({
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
    Then throws without calling http client
    */
    it('should throw when name is empty', async () => {
      const sdk = new MockSDK('http://localhost:19191');

      const error = await sdk.fireEvent('').catch((reason: unknown) => reason);
      expect(error).toBeInstanceOf(OASMockValidationError);
      expect(error).toMatchObject({ message: 'Event name is required' });
      expect(mockHttpClient.fireEvent).not.toHaveBeenCalled();
    });

    /*
    Scenario: Firing event with a delivery delay beyond 24h
    Given a non-negative delay greater than 86400000 ms
    When fireEvent is called
    Then forwards the delay without the example delay bound
    */
    it('should accept delivery delays beyond 24h', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.fireEvent).mockResolvedValue({ success: true });

      await sdk.fireEvent('user.created', { delay: 86_400_001 });

      expect(mockHttpClient.fireEvent).toHaveBeenCalledWith({
        name: 'user.created',
        delay: 86_400_001,
        global: true,
      });
    });

    /*
    Scenario: Firing event that fails
    Given an event name
    When http client returns failure
    Then fireEvent rejects with a fixed OASMockApiError message
    */
    it('should throw when fire fails', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      const response = { success: false, name: 'event-name-not-used' };
      vi.mocked(mockHttpClient.fireEvent).mockResolvedValue(response);

      const failure = await sdk.fireEvent('boom').catch((reason: unknown) => reason);
      expect(failure).toBeInstanceOf(OASMockApiError);
      expect(failure).toMatchObject({ message: 'Failed to fire event', details: response });
    });
  });

  describe('pushToChannel', () => {
    /*
    Scenario: Pushing broadcast message
    Given a channel and payload
    When pushToChannel is called
    Then sends channel and payload to http client
    */
    it('should push broadcast message', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.postMessage).mockResolvedValue({ success: true });

      await sdk.pushToChannel('/schema/user/updates', { payload: { kind: 'ping' } });

      expect(mockHttpClient.postMessage).toHaveBeenCalledWith({
        channel: '/schema/user/updates',
        payload: { kind: 'ping' },
      });
    });

    /*
    Scenario: Pushing targeted message
    Given a channel, connection id, and payload
    When pushToChannel is called
    Then sends connectionId to http client
    */
    it('should push targeted message', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.postMessage).mockResolvedValue({ success: true });

      await sdk.pushToChannel('/schema/user/updates', {
        connectionId: 'conn-1',
        payload: { kind: 'dm' },
      });

      expect(mockHttpClient.postMessage).toHaveBeenCalledWith({
        channel: '/schema/user/updates',
        connectionId: 'conn-1',
        payload: { kind: 'dm' },
      });
    });

    /*
    Scenario: Pushing an array payload
    Given a channel and an array payload
    When pushToChannel is called
    Then sends the array payload verbatim to http client
    */
    it('should push array payload verbatim', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.postMessage).mockResolvedValue({ success: true });
      const payload = [{ orderId: 'grid-1' }];

      await sdk.pushToChannel('/qoden/OpenOrders', { payload });

      expect(mockHttpClient.postMessage).toHaveBeenCalledWith({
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
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.postMessage).mockResolvedValue({ success: true });

      await sdk.pushToChannel('/schema/user/updates', { delay: '25h' });

      expect(mockHttpClient.postMessage).toHaveBeenCalledWith({
        channel: '/schema/user/updates',
        delay: 90_000_000,
      });
    });

    /*
    Scenario: Pushing without a channel
    Given an empty channel
    When pushToChannel is called
    Then throws without calling http client
    */
    it('should throw when channel is empty', async () => {
      const sdk = new MockSDK('http://localhost:19191');

      const error = await sdk.pushToChannel('', { payload: {} }).catch((reason: unknown) => reason);
      expect(error).toBeInstanceOf(OASMockValidationError);
      expect(error).toMatchObject({ message: 'Channel is required' });
      expect(mockHttpClient.postMessage).not.toHaveBeenCalled();
    });
  });

  describe('getConsumerList', () => {
    /*
    Scenario: Listing consumers with channel filter
    Given a channel
    When getConsumerList is called
    Then maps consumers into SDK wrappers
    */
    it('should map consumers into wrappers', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.listConsumers).mockResolvedValue({
        consumers: [
          { connectionId: 'conn-1', channel: '/schema/user/updates', protocol: 'ws', streams: [] },
        ],
      });

      const consumers = await sdk.getConsumerList('/schema/user/updates');

      expect(mockHttpClient.listConsumers).toHaveBeenCalledWith('/schema/user/updates');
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
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.listConsumers).mockResolvedValue({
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
      expect(consumers[0]?.path).toBe('/qoden/ws/account/qa-A');
    });

    /*
    Scenario: Listing all consumers without filter
    Given no channel
    When asyncConsumers.getList is called
    Then calls http client without channel
    */
    it('should list all consumers via asyncConsumers facade', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.listConsumers).mockResolvedValue({ consumers: [] });

      await sdk.asyncConsumers.getList();

      expect(mockHttpClient.listConsumers).toHaveBeenCalledWith(undefined);
    });

    /*
    Scenario: Listing consumers with no response
    Given http client returns undefined
    When getConsumerList is called
    Then returns empty array
    */
    it('should return empty list when response is undefined', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.listConsumers).mockResolvedValue(undefined);

      const result = await sdk.getConsumerList();

      expect(result).toEqual([]);
    });

    /*
    Scenario: Rejecting malformed server consumer records
    Given a server consumer with a missing connection ID, empty channel, or invalid protocol
    When getConsumerList is called
    Then it throws an OASMockApiError carrying the malformed record
    */
    it.each<[string, Record<string, unknown>, string]>([
      [
        'missing connectionId',
        { channel: '/ch', protocol: 'ws' },
        'Malformed consumer record: connectionId must be a non-empty string',
      ],
      [
        'empty channel',
        { connectionId: 'conn-1', channel: '', protocol: 'ws' },
        'Malformed consumer record: channel must be a non-empty string',
      ],
      [
        'invalid protocol',
        { connectionId: 'conn-1', channel: '/ch', protocol: 'http' },
        'Malformed consumer record: protocol must be "ws" or "signalr"',
      ],
    ])('should reject a consumer with %s', async (_label, consumer, message) => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.listConsumers).mockResolvedValue({
        consumers: [consumer] as never,
      });

      const error = await sdk.getConsumerList().catch((reason: unknown) => reason);

      expect(error).toBeInstanceOf(OASMockApiError);
      expect(error).toMatchObject({ message, details: consumer });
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
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.disconnectConsumer).mockResolvedValue({ success: true });

      await sdk.disconnectConsumer('conn-9', { abrupt: true });

      expect(mockHttpClient.disconnectConsumer).toHaveBeenCalledWith('conn-9', { abrupt: true });
    });

    /*
    Scenario: Disconnecting consumer without options
    Given a connection id only
    When disconnectConsumer is called
    Then omits the query parameter
    */
    it('should omit query when no options provided', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.disconnectConsumer).mockResolvedValue({ success: true });

      await sdk.disconnectConsumer('conn-9');

      expect(mockHttpClient.disconnectConsumer).toHaveBeenCalledWith('conn-9', undefined);
    });

    /*
    Scenario: Disconnecting consumer without a connection id
    Given an empty connection id
    When disconnectConsumer is called
    Then throws
    */
    it('should throw when connectionId is empty', async () => {
      const sdk = new MockSDK('http://localhost:19191');

      const error = await sdk.disconnectConsumer('').catch((reason: unknown) => reason);
      expect(error).toBeInstanceOf(OASMockValidationError);
      expect(error).toMatchObject({ message: 'Connection ID is required' });
    });
  });

  describe('asyncChannel', () => {
    /*
    Scenario: Creating an async channel facade with the default protocol
    Given an SDK instance and an address
    When asyncChannel is called without a protocol
    Then a channel facade is constructed with the default ws protocol
    */
    it('should create a channel with the default ws protocol', () => {
      const sdk = new MockSDK('http://localhost:19191');
      const channel = sdk.asyncChannel('/schema-prefix/user/updates');

      expect(mockAsyncChannel).toHaveBeenCalledWith(sdk, '/schema-prefix/user/updates', 'ws');
      expect(channel).toBe(mockAsyncChannel.mock.results[0]?.value);
    });

    /*
    Scenario: Creating an async channel facade bound to a SignalR hub
    Given an SDK instance, an address, and the signalr protocol
    When asyncChannel is called
    Then the channel facade is constructed with the signalr protocol
    */
    it('should create a channel with the signalr protocol', () => {
      const sdk = new MockSDK('http://localhost:19191');
      const channel = sdk.asyncChannel('/qoden/OpenOrders', 'signalr');

      expect(mockAsyncChannel).toHaveBeenCalledWith(sdk, '/qoden/OpenOrders', 'signalr');
      expect(channel).toBe(mockAsyncChannel.mock.results[0]?.value);
    });
  });

  describe('state facade', () => {
    /*
    Scenario: Listing all state namespaces through the facade
    Given an HTTP client returning namespaced state
    When sdk.state.list is called
    Then returns the snapshot data
    */
    it('should list state via the facade', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.listState).mockResolvedValue({
        data: { '': { a: 1 }, v1: { b: 2 } },
      });

      const result = await sdk.state.list();

      expect(result).toEqual({ '': { a: 1 }, v1: { b: 2 } });
    });

    /*
    Scenario: Reading a namespace while preserving its leading slash
    Given a namespace '/v1'
    When sdk.state.get is called
    Then queries the raw schema-prefix namespace '/v1'
    */
    it('should preserve the schema-prefix namespace when reading state', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.getStateNamespace).mockResolvedValue({ data: { a: 1 } });

      const result = await sdk.state.get('/v1/');

      expect(mockHttpClient.getStateNamespace).toHaveBeenCalledWith('/v1');
      expect(result).toEqual({ a: 1 });
    });

    /*
    Scenario: Reading a missing namespace response
    Given the HTTP client returns undefined
    When sdk.state.get is called
    Then returns an empty state map
    */
    it('should return empty map when state response is absent', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.getStateNamespace).mockResolvedValue(undefined);

      expect(await sdk.state.get('v1')).toEqual({});
    });

    /*
    Scenario: Writing state with operators
    Given operator entries and a namespace
    When sdk.state.set is called
    Then forwards the values map to the HTTP client
    */
    it('should write state values via the facade', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.setStateValues).mockResolvedValue({ success: true });
      const values = { 'orders.count': { increment: 1 }, obsolete: null };

      await sdk.state.set(values, '/v1');

      expect(mockHttpClient.setStateValues).toHaveBeenCalledWith('/v1', values);
    });

    /*
    Scenario: Accepting server-compatible mixed and numeric-string state operators
    Given mixed operator keys, ignored non-winning payloads, extra keys, and numeric-string increments
    When sdk.state.set is called
    Then forwards the values map to the HTTP client unchanged
    */
    it('should accept mixed operators, extra keys, and numeric-string increments', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.setStateValues).mockResolvedValue({ success: true });
      const values: TStateValues = {
        count: { increment: '2.5', append: 'ignored' },
        replaced: { value: 4, increment: 'nope' },
        extra: { value: 1, extra: true },
        explicitNull: { value: null },
      };

      await sdk.state.set(values);

      expect(mockHttpClient.setStateValues).toHaveBeenCalledWith('', values);
    });

    /*
    Scenario: Clearing a state namespace
    Given a namespace
    When sdk.state.clearNamespace is called
    Then invokes the namespace clear HTTP client operation
    */
    it('should clear a state namespace', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.clearStateNamespace).mockResolvedValue({ success: true });

      await sdk.state.clearNamespace('/v1');

      expect(mockHttpClient.clearStateNamespace).toHaveBeenCalledWith('/v1');
    });

    /*
    Scenario: Clearing all state
    Given the clearAll helper
    When sdk.state.clearAll is called
    Then invokes the clear all HTTP client operation
    */
    it('should clear all state', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.clearAllState).mockResolvedValue({ success: true });

      await sdk.state.clearAll();

      expect(mockHttpClient.clearAllState).toHaveBeenCalledWith();
    });

    /*
    Scenario: Clearing the empty namespace by default
    Given no namespace argument
    When sdk.state.clearNamespace is called
    Then clears the empty namespace
    */
    it('should clear the empty namespace by default', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.clearStateNamespace).mockResolvedValue({ success: true });

      await sdk.state.clearNamespace();

      expect(mockHttpClient.clearStateNamespace).toHaveBeenCalledWith('');
    });

    /*
    Scenario: Rejecting dot-segment state namespaces before HTTP calls
    Given a dot-segment namespace
    When state.get, state.set, and state.clearNamespace are called
    Then each rejects with a clear error and makes no HTTP request
    */
    it.each(['.', '..'])('should reject dot-segment namespace %s', async (namespace) => {
      const sdk = new MockSDK('http://localhost:19191');

      await expect(sdk.state.get(namespace)).rejects.toThrow(OASMockValidationError);
      await expect(sdk.state.set({ a: 1 }, namespace)).rejects.toThrow(OASMockValidationError);
      await expect(sdk.state.clearNamespace(namespace)).rejects.toThrow(OASMockValidationError);
      expect(mockHttpClient.getStateNamespace).not.toHaveBeenCalled();
      expect(mockHttpClient.setStateValues).not.toHaveBeenCalled();
      expect(mockHttpClient.clearStateNamespace).not.toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting malformed state operator shapes before HTTP calls
    Given state values with invalid increment, append, merge, or value operators
    When sdk.state.set is called
    Then it rejects with OASMockValidationError and makes no HTTP request
    */
    it.each<[string, TStateValues]>([
      ['whitespace-padded increment string', { count: { increment: ' 2 ' } }],
      ['empty increment string', { count: { increment: '' } }],
      ['non-numeric increment string', { count: { increment: '2px' } }],
      ['null increment', { count: { increment: null as unknown as number } }],
      ['boolean increment', { count: { increment: true as unknown as number } }],
      ['non-finite increment', { count: { increment: Number.NaN } }],
      ['non-array append', { items: { append: 'x' as unknown as unknown[] } }],
      ['array merge', { config: { merge: [] as unknown as Record<string, unknown> } }],
      ['null merge', { config: { merge: null as unknown as Record<string, unknown> } }],
      ['undefined value operator', { current: { value: undefined } }],
      ['undefined entry', { current: undefined } as unknown as TStateValues],
    ])('should reject malformed state values with %s', async (_label, values) => {
      const sdk = new MockSDK('http://localhost:19191');

      await expect(sdk.state.set(values)).rejects.toBeInstanceOf(OASMockValidationError);
      expect(mockHttpClient.setStateValues).not.toHaveBeenCalled();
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
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.getRequests).mockResolvedValue({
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
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.getRequests).mockResolvedValue({ data: [] });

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

      expect(mockHttpClient.getRequests).toHaveBeenCalledWith({
        path_glob: '/orders/*',
        path_prefix: '/orders',
        protocol: 'http',
        response_code: 201,
        'body.items.id': '1',
        'query.page': '2',
        order: 'asc',
        from_seq: 10,
      });
    });

    /*
    Scenario: Encoding history field filter names before forwarding
    Given bodyFields and queryFields with reserved query characters
    When getRequestList is called
    Then forwards percent-encoded field names to the HTTP client
    */
    it('should encode history field filter names', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.getRequests).mockResolvedValue({ data: [] });

      await sdk.getRequestList({
        bodyFields: { 'a&b': '1' },
        queryFields: { 'a&b': '2' },
      });

      expect(mockHttpClient.getRequests).toHaveBeenCalledWith({
        'body.a%26b': '1',
        'query.a%26b': '2',
      });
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
      const sdk = new MockSDK('http://localhost:19191', { trackExamples: false });
      vi.mocked(mockHttpClient.createExample).mockResolvedValue({ success: true, id: 'ex-1' });

      await sdk.setExample({ path: '/test' }, { code: 200, delay: '250ms', drop: 'close' });

      expect(mockHttpClient.createExample).toHaveBeenCalledWith(
        expect.objectContaining({ delay: 250, drop: 'close' })
      );
    });

    /*
    Scenario: Rejecting sync example delays beyond 24h
    Given response data with a delay above the example delay bound
    When setExample is called
    Then throws before calling the HTTP client
    */
    it('should reject sync example delays above 24h', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.createExample).mockResolvedValue({ success: true, id: 'ex-1' });

      await expect(
        sdk.setExample({ path: '/test' }, { code: 200, delay: 86_400_001 })
      ).rejects.toThrow('Invalid delay');
      expect(mockHttpClient.createExample).not.toHaveBeenCalled();
    });
  });

  describe('management stream filters', () => {
    /*
    Scenario: Lazily constructing the management stream on first subscription
    Given an SDK configured with stream options
    When sdk.on is called with a filter object
    Then one stream is constructed with the derived URL, hooks, and factory and receives the filter
    */
    it('should lazily construct the stream and delegate a filter subscription', () => {
      const wsFactory = vi.fn();
      const onStreamError = vi.fn();
      const onStreamDebug = vi.fn();
      const sdk = new MockSDK('https://example.com/', {
        wsFactory,
        onStreamError,
        onStreamDebug,
      });
      const handler = vi.fn();
      const filters: IStreamFilters = { types: ['request', 'response'], protocols: 'http' };

      expect(mockManagementStream).not.toHaveBeenCalled();
      const off = sdk.on(filters, handler);

      expect(mockManagementStream).toHaveBeenCalledTimes(1);
      expect(mockManagementStream).toHaveBeenCalledWith(
        'wss://example.com/_mock/stream',
        wsFactory,
        onStreamError,
        onStreamDebug
      );
      expect(streamInstances).toHaveLength(1);
      expect(streamInstances[0]?.subscribe).toHaveBeenCalledWith(filters, handler);
      expect(off).toBe(streamInstances[0]?.subscribe.mock.results[0]?.value);
    });

    /*
    Scenario: Reusing the management stream for multiple subscriptions
    Given an SDK that already constructed its management stream
    When two instances subscribe with different filters
    Then both subscriptions reach the same stream instance and each receives its unsubscribe function
    */
    it('should reuse the stream and return stream unsubscribe functions', () => {
      const sdk = new MockSDK('https://example.com');
      const firstHandler = vi.fn();
      const secondHandler = vi.fn();

      const offFirst = sdk.on({ types: 'request' }, firstHandler);
      const offSecond = sdk.on({ types: 'response' }, secondHandler);

      expect(streamInstances).toHaveLength(1);
      expect(streamInstances[0]?.subscribe).toHaveBeenNthCalledWith(
        1,
        { types: 'request' },
        firstHandler
      );
      expect(streamInstances[0]?.subscribe).toHaveBeenNthCalledWith(
        2,
        { types: 'response' },
        secondHandler
      );
      expect(offFirst).toBe(streamInstances[0]?.subscribe.mock.results[0]?.value);
      expect(offSecond).toBe(streamInstances[0]?.subscribe.mock.results[1]?.value);
    });
  });

  describe('stream subscription selectors', () => {
    /*
    Scenario: Subscribing by envelope type
    Given an SDK with a mocked management stream
    When sdk.onType is called for a domain or control type
    Then the stream receives a filter pinned to that type
    */
    it.each<[string, IStreamFilters]>([
      ['request', { types: ['request'] }],
      ['subscribed', { types: ['subscribed'] }],
    ])('should subscribe onType(%s) with a pinned type filter', (kind, expectedFilters) => {
      const sdk = new MockSDK('https://example.com');
      const handler = vi.fn();

      const off = sdk.onType(kind as 'request' | 'subscribed', handler);

      expect(streamInstances[0]?.subscribe).toHaveBeenCalledWith(expectedFilters, handler);
      expect(typeof off).toBe('function');
      off();
    });

    /*
    Scenario: Rejecting invalid onType selectors before subscribing
    Given an SDK with a mocked management stream
    When sdk.onType is called with an empty, whitespace, non-string, or unknown kind
    Then it throws OASMockValidationError synchronously and never subscribes
    */
    it.each<[string, unknown]>([
      ['empty', ''],
      ['whitespace', '   '],
      ['non-string', 42],
      ['unknown', 'requst'],
    ])('should reject invalid onType(%s) without subscribing', (_name, kind) => {
      const sdk = new MockSDK('https://example.com');
      const handler = vi.fn();

      expect(() => sdk.onType(kind as 'request', handler)).toThrow(OASMockValidationError);
      expect(mockManagementStream).not.toHaveBeenCalled();
      expect(streamInstances.every((stream) => stream.subscribe.mock.calls.length === 0)).toBe(
        true
      );
    });

    /*
    Scenario: Subscribing to event envelopes by name
    Given an SDK with a mocked management stream
    When sdk.onEvent is called with a reserved-looking or empty event name
    Then the stream receives the event name filter with event types pinned
    */
    it.each([
      ['request', ['request']],
      ['', ['']],
    ] as const)('should subscribe onEvent(%j) with event types pinned', (event, expectedEvents) => {
      const sdk = new MockSDK('https://example.com');
      const handler = vi.fn();

      const off = sdk.onEvent(event, handler);

      expect(streamInstances[0]?.subscribe).toHaveBeenCalledWith(
        { events: [...expectedEvents], types: ['event'] },
        handler
      );
      off();
    });

    /*
    Scenario: Keeping the legacy push selector
    Given an SDK with a mocked management stream
    When sdk.on('push') is called
    Then the stream receives a filter pinned to push types
    */
    it('should keep the legacy push selector', () => {
      const sdk = new MockSDK('https://example.com');

      const off = sdk.on('push', () => {});

      expect(streamInstances[0]?.subscribe).toHaveBeenCalledWith(
        { types: ['push'] },
        expect.any(Function)
      );
      off();
    });

    /*
    Scenario: Ignoring supplied types on onEvent
    Given options with merged filters plus a runtime-supplied types value
    When sdk.onEvent is called with an event name
    Then the stream receives the event name, pinned event types, and merged filters
    */
    it('should merge options on onEvent while ignoring supplied types', () => {
      const sdk = new MockSDK('https://example.com');
      const options: IStreamFilters = {
        methods: ['POST'],
        pathPrefixes: '/orders',
        protocols: 'http',
        types: 'request',
      };

      const off = sdk.onEvent('user.created', () => {}, options);

      expect(streamInstances[0]?.subscribe).toHaveBeenCalledWith(
        {
          methods: ['POST'],
          pathPrefixes: '/orders',
          protocols: 'http',
          events: ['user.created'],
          types: ['event'],
        },
        expect.any(Function)
      );
      off();
    });

    /*
    Scenario: Merging filters on onType
    Given methods, pathPrefixes, and protocols options
    When sdk.onType is called for request envelopes
    Then the stream receives request types and the merged filters
    */
    it('should merge options on onType', () => {
      const sdk = new MockSDK('https://example.com');

      const off = sdk.onType('request', () => {}, {
        methods: ['GET'],
        pathPrefixes: '/orders',
        protocols: 'http',
      });

      expect(streamInstances[0]?.subscribe).toHaveBeenCalledWith(
        {
          methods: ['GET'],
          pathPrefixes: '/orders',
          protocols: 'http',
          types: ['request'],
        },
        expect.any(Function)
      );
      off();
    });

    /*
    Scenario: Ignoring supplied types on onType
    Given runtime-supplied extra types alongside valid options
    When sdk.onType('request') is called
    Then the stream receives only the pinned request types with the other options
    */
    it('should ignore supplied types on onType', () => {
      const sdk = new MockSDK('https://example.com');
      const options: IStreamFilters = { methods: 'POST', types: ['response'] };

      const off = sdk.onType('request', () => {}, options);

      expect(streamInstances[0]?.subscribe).toHaveBeenCalledWith(
        { methods: 'POST', types: ['request'] },
        expect.any(Function)
      );
      off();
    });

    /*
    Scenario: Ignoring supplied types on the legacy on selector
    Given runtime-supplied extra types on a legacy selector call
    When sdk.on('push', handler, options) is called
    Then the stream receives pinned push types and remaining options
    */
    it('should ignore supplied types on legacy on selector', () => {
      const sdk = new MockSDK('https://example.com');
      const options: IStreamFilters = { types: 'request', methods: 'POST' };

      const off = sdk.on('push', () => {}, options);

      expect(streamInstances[0]?.subscribe).toHaveBeenCalledWith(
        { methods: 'POST', types: ['push'] },
        expect.any(Function)
      );
      off();
    });

    /*
    Scenario: Ignoring supplied types on an event-name on selector
    Given runtime-supplied extra types on a non-legacy string selector call
    When sdk.on('user.created', handler, options) is called
    Then the stream receives the event filter with pinned event types
    */
    it('should ignore supplied types on event string on selector', () => {
      const sdk = new MockSDK('https://example.com');
      const options: IStreamFilters = { types: 'response', methods: 'POST' };

      const off = sdk.on('user.created', () => {}, options);

      expect(streamInstances[0]?.subscribe).toHaveBeenCalledWith(
        { methods: 'POST', events: ['user.created'], types: ['event'] },
        expect.any(Function)
      );
      off();
    });
  });

  describe('typed on filter overloads', () => {
    /*
    Scenario: Inferring a request envelope from a scalar types filter
    Given a callback that reads the request payload without an annotation
    When sdk.on is called with types 'request'
    Then the callback is typed as a request envelope and subscribed through the stream
    */
    it('should infer a request envelope from scalar types filter', () => {
      const sdk = new MockSDK('https://example.com');
      const requestIds: Array<string | undefined> = [];

      const off = sdk.on({ types: 'request' }, (envelope) => {
        requestIds.push(envelope.request.requestId);
      });
      const subscribedHandler = streamInstances[0]?.subscribe.mock.calls[0]?.[1] as (
        envelope: unknown
      ) => void;
      subscribedHandler({
        type: 'request',
        ts: 1,
        request: { action: 'accepted', requestId: 'r-1' },
      });

      expect(streamInstances[0]?.subscribe).toHaveBeenCalledWith(
        { types: 'request' },
        expect.any(Function)
      );
      expect(requestIds).toEqual(['r-1']);
      off();
    });

    /*
    Scenario: Inferring a request envelope from a readonly tuple types filter
    Given a callback that reads the request payload without an annotation
    When sdk.on is called with a one-element readonly types array
    Then the callback is typed as a request envelope and subscribed through the stream
    */
    it('should infer a request envelope from a readonly tuple types filter', () => {
      const sdk = new MockSDK('https://example.com');
      const requestIds: Array<string | undefined> = [];

      const off = sdk.on({ types: ['request'] as const }, (envelope) => {
        requestIds.push(envelope.request.requestId);
      });
      const subscribedHandler = streamInstances[0]?.subscribe.mock.calls[0]?.[1] as (
        envelope: unknown
      ) => void;
      subscribedHandler({
        type: 'request',
        ts: 1,
        request: { action: 'accepted', requestId: 'r-2' },
      });

      expect(streamInstances[0]?.subscribe).toHaveBeenCalledWith(
        { types: ['request'] },
        expect.any(Function)
      );
      expect(requestIds).toEqual(['r-2']);
      off();
    });
  });

  describe('stream lifecycle', () => {
    /*
    Scenario: Closing an active management stream
    Given an active management stream subscription
    When sdk.close or sdk.dispose is called
    Then the management stream close is invoked
    */
    it.each(['close', 'dispose'] as const)('should close the management stream on %s', (method) => {
      const sdk = new MockSDK('https://example.com');
      sdk.onType('request', () => {});
      const stream = streamInstances[0];

      sdk[method]();

      expect(stream?.close).toHaveBeenCalledTimes(1);
    });

    /*
    Scenario: Tearing down before any stream exists
    Given an SDK that has not subscribed to the management stream
    When close and dispose are called
    Then no stream is constructed and no error is thrown
    */
    it('should tolerate teardown before any stream exists', () => {
      const sdk = new MockSDK('https://example.com');

      expect(() => {
        sdk.close();
        sdk.dispose();
      }).not.toThrow();
      expect(mockManagementStream).not.toHaveBeenCalled();
    });

    /*
    Scenario: Calling stream teardown repeatedly
    Given a management stream subscription
    When close and dispose are called multiple times
    Then every call delegates to the stream and no error is thrown
    */
    it('should tolerate repeated close and dispose calls', () => {
      const sdk = new MockSDK('https://example.com');
      sdk.onType('request', () => {});
      const stream = streamInstances[0];

      expect(() => {
        sdk.close();
        sdk.close();
        sdk.dispose();
        sdk.dispose();
      }).not.toThrow();
      expect(stream?.close).toHaveBeenCalledTimes(4);
    });

    /*
    Scenario: Subscribing again after close
    Given a management stream that was closed
    When a new subscription is made
    Then the SDK delegates the subscription to the stream and returns an unsubscribe function
    */
    it('should allow subscribing again after close', () => {
      const sdk = new MockSDK('https://example.com');
      const offFirst = sdk.onType('request', () => {});
      sdk.close();

      const offSecond = sdk.onType('request', () => {});

      expect(streamInstances[0]?.subscribe).toHaveBeenCalledTimes(2);
      expect(typeof offSecond).toBe('function');
      offSecond();
      offFirst();
    });
  });

  describe('stream diagnostics and inherited hooks', () => {
    /*
    Scenario: Forwarding stream diagnostics hooks
    Given an SDK configured with onStreamError and onStreamDebug
    When a stream subscription is created
    Then both hooks are passed to the management stream constructor
    */
    it('should forward root stream diagnostic hooks', () => {
      const onStreamError = vi.fn();
      const onStreamDebug = vi.fn();
      const sdk = new MockSDK('https://example.com', { onStreamError, onStreamDebug });

      const off = sdk.onType('request', () => {});

      expect(streamInstances[0]?.onStreamError).toBe(onStreamError);
      expect(streamInstances[0]?.onStreamDebug).toBe(onStreamDebug);
      off();
    });

    /*
    Scenario: Inheriting onStreamDebug on scopes
    Given a parent SDK configured with onStreamDebug
    When a scope opens its own stream
    Then the scoped stream receives the inherited debug hook
    */
    it('should inherit onStreamDebug on scopes', () => {
      const onStreamDebug = vi.fn();
      const sdk = new MockSDK('https://example.com', { onStreamDebug });
      const scope = sdk.createScope();

      const off = scope.onType('request', () => {});

      expect(streamInstances[0]?.onStreamDebug).toBe(onStreamDebug);
      off();
    });

    /*
    Scenario: Disabling inherited onStreamDebug on a scope
    Given a parent SDK configured with onStreamDebug
    When a scope explicitly passes onStreamDebug undefined
    Then the scoped stream receives no debug hook
    */
    it('should disable inherited onStreamDebug with explicit undefined', () => {
      const onStreamDebug = vi.fn();
      const sdk = new MockSDK('https://example.com', { onStreamDebug });
      const scope = sdk.createScope({ onStreamDebug: undefined });

      const off = scope.onType('request', () => {});

      expect(streamInstances[0]?.onStreamDebug).toBeUndefined();
      off();
    });

    /*
    Scenario: Inheriting onStreamError on scopes
    Given a parent SDK configured with onStreamError
    When a scope opens its own stream
    Then the scoped stream receives the inherited error hook
    */
    it('should inherit onStreamError on scopes', () => {
      const onStreamError = vi.fn();
      const sdk = new MockSDK('https://example.com', { onStreamError });
      const scope = sdk.createScope();

      const off = scope.onType('request', () => {});

      expect(streamInstances[0]?.onStreamError).toBe(onStreamError);
      off();
    });

    /*
    Scenario: Disabling inherited onStreamError on a scope
    Given a parent SDK configured with onStreamError
    When a scope explicitly passes onStreamError undefined
    Then the scoped stream receives no error hook
    */
    it('should disable inherited onStreamError with explicit undefined', () => {
      const onStreamError = vi.fn();
      const sdk = new MockSDK('https://example.com', { onStreamError });
      const scope = sdk.createScope({ onStreamError: undefined });

      const off = scope.onType('request', () => {});

      expect(streamInstances[0]?.onStreamError).toBeUndefined();
      off();
    });
  });

  describe('runtime validation guards', () => {
    /*
    Scenario: Rejecting invalid paths and methods in onRequest
    Given an empty/whitespace path or an invalid method
    When onRequest is called
    Then it throws OASMockValidationError before creating a builder
    */
    it.each<[string, unknown, unknown]>([
      ['empty path', '', undefined],
      ['whitespace path', '   ', undefined],
      ['null path', null, undefined],
      ['lowercase method', '/x', 'post'],
      ['unknown method', '/x', 'BAD'],
    ])('should reject %s', (_name, path, method) => {
      const sdk = new MockSDK('http://localhost:19191');

      expect(() => sdk.onRequest(path as string, method as TMethod | undefined)).toThrow(
        OASMockValidationError
      );
    });

    /*
    Scenario: Rejecting malformed response data through the request builder before HTTP
    Given a request builder and malformed response data
    When respondWith or respondWithOnce is called
    Then it rejects with OASMockValidationError without calling the HTTP client
    */
    it.each<[string, (sdk: MockSDK) => Promise<string>]>([
      ['respondWith null', (sdk) => sdk.onRequest('/test').respondWith(null as never)],
      ['respondWith array', (sdk) => sdk.onRequest('/test').respondWith([] as never)],
      ['respondWith invalid code', (sdk) => sdk.onRequest('/test').respondWith({ code: 200.5 })],
      ['respondWithOnce null', (sdk) => sdk.onRequest('/test').respondWithOnce(null as never)],
      [
        'respondWithOnce invalid code',
        (sdk) => sdk.onRequest('/test').respondWithOnce({ code: 200.5 }),
      ],
    ])('request builder should reject %s before HTTP', async (_name, call) => {
      const sdk = new MockSDK('http://localhost:19191');

      await expect(call(sdk)).rejects.toBeInstanceOf(OASMockValidationError);
      expect(mockHttpClient.createExample).not.toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting malformed setExample conditions
    Given non-object conditions, missing/empty path, invalid method, or invalid condition values
    When setExample is called
    Then it rejects with OASMockValidationError without calling the HTTP client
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
      ['null query condition value', { path: '/x', '{$request.query.id}': null }],
      ['array header condition value', { path: '/x', '{$request.header.x}': ['1'] }],
      ['null header condition value', { path: '/x', '{$request.header.x}': null }],
      ['array cookie condition value', { path: '/x', '{$request.cookie.session}': ['1'] }],
      ['null cookie condition value', { path: '/x', '{$request.cookie.session}': null }],
    ])('should reject %s', async (_name, conditions) => {
      const sdk = new MockSDK('http://localhost:19191');

      await expect(
        sdk.setExample(conditions as IRequestConditions, { code: 200 })
      ).rejects.toBeInstanceOf(OASMockValidationError);
      expect(mockHttpClient.createExample).not.toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting malformed setExample response data
    Given non-object response data, non-integer codes, flags, or header values
    When setExample is called
    Then it rejects with OASMockValidationError without calling the HTTP client
    */
    it.each<[string, unknown]>([
      ['null response data', null],
      ['array response data', []],
      ['string response data', 'data'],
      ['fractional code', { code: 200.5 }],
      ['non-boolean once', { code: 200, once: 'yes' }],
      ['non-boolean validate', { code: 200, validate: 1 }],
      ['non-record headers', { code: 200, headers: [] }],
      ['non-string header value', { code: 200, headers: { x: 1 } }],
    ])('should reject %s', async (_name, responseData) => {
      const sdk = new MockSDK('http://localhost:19191');

      await expect(
        sdk.setExample({ path: '/test' }, responseData as IResponseData)
      ).rejects.toBeInstanceOf(OASMockValidationError);
      expect(mockHttpClient.createExample).not.toHaveBeenCalled();
    });

    /*
    Scenario: Accepting sync example integer response codes outside the async range
    Given setExample response data with integer codes below 100 or above 599
    When setExample is called
    Then the integer code is forwarded to the HTTP client without local range rejection
    */
    it.each([99, 600])('setExample should forward sync response code %s', async (code) => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.createExample).mockResolvedValue({
        success: true,
        id: 'example-1',
      });

      await sdk.setExample({ path: '/test' }, { code });

      const calledWith = vi.mocked(mockHttpClient.createExample).mock.calls[0]?.[0];
      expect(calledWith?.response.code).toBe(code);
    });

    /*
    Scenario: Rejecting malformed fireEvent options
    Given null, array, string, or number options
    When fireEvent is called
    Then it rejects with OASMockValidationError without calling the HTTP client
    */
    it.each<[string, unknown]>([
      ['null', null],
      ['array', []],
      ['string', 'options'],
      ['number', 1],
    ])('fireEvent should reject %s options', async (_name, options) => {
      const sdk = new MockSDK('http://localhost:19191');

      await expect(
        sdk.fireEvent('user.created', options as IFireEventOptions)
      ).rejects.toBeInstanceOf(OASMockValidationError);
      expect(mockHttpClient.fireEvent).not.toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting malformed fireEvent option fields
    Given a non-object payload or non-boolean global flag
    When fireEvent is called
    Then it rejects with OASMockValidationError before HTTP
    */
    it.each<[string, IFireEventOptions]>([
      ['array payload', { payload: [] as unknown as Record<string, unknown> }],
      ['string payload', { payload: 'x' as unknown as Record<string, unknown> }],
      ['non-boolean global', { global: 'yes' as unknown as boolean }],
    ])('fireEvent should reject %s', async (_name, options) => {
      const sdk = new MockSDK('http://localhost:19191');

      await expect(sdk.fireEvent('user.created', options)).rejects.toBeInstanceOf(
        OASMockValidationError
      );
      expect(mockHttpClient.fireEvent).not.toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting malformed pushToChannel options
    Given null, array, string, or number options
    When pushToChannel is called
    Then it rejects with OASMockValidationError without calling the HTTP client
    */
    it.each<[string, unknown]>([
      ['null', null],
      ['array', []],
      ['string', 'options'],
      ['number', 1],
    ])('pushToChannel should reject %s options', async (_name, options) => {
      const sdk = new MockSDK('http://localhost:19191');

      await expect(sdk.pushToChannel('/ch', options as IPushMessageOptions)).rejects.toBeInstanceOf(
        OASMockValidationError
      );
      expect(mockHttpClient.postMessage).not.toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting malformed pushToChannel connection IDs
    Given an empty or non-string connectionId option
    When pushToChannel is called
    Then it rejects with OASMockValidationError before HTTP
    */
    it.each<[string, unknown]>([
      ['empty connection id', ''],
      ['whitespace connection id', '   '],
      ['number connection id', 1],
    ])('pushToChannel should reject %s', async (_name, connectionId) => {
      const sdk = new MockSDK('http://localhost:19191');

      await expect(
        sdk.pushToChannel('/ch', {
          connectionId: connectionId as string,
          payload: {},
        })
      ).rejects.toBeInstanceOf(OASMockValidationError);
      expect(mockHttpClient.postMessage).not.toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting malformed disconnectConsumer options
    Given null, array, string, or number options
    When disconnectConsumer is called
    Then it rejects with OASMockValidationError without calling the HTTP client
    */
    it.each<[string, unknown]>([
      ['null', null],
      ['array', []],
      ['string', 'options'],
      ['number', 1],
    ])('disconnectConsumer should reject %s options', async (_name, options) => {
      const sdk = new MockSDK('http://localhost:19191');

      await expect(
        sdk.disconnectConsumer('conn-1', options as IDisconnectOptions)
      ).rejects.toBeInstanceOf(OASMockValidationError);
      expect(mockHttpClient.disconnectConsumer).not.toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting empty or non-string consumer list channel filters
    Given an empty, whitespace, or non-string channel filter
    When getConsumerList is called
    Then it rejects with OASMockValidationError without calling the HTTP client
    */
    it.each<[string, unknown]>([
      ['empty channel', ''],
      ['whitespace channel', '   '],
      ['number channel', 1],
    ])('getConsumerList should reject %s', async (_name, channel) => {
      const sdk = new MockSDK('http://localhost:19191');

      await expect(sdk.getConsumerList(channel as string)).rejects.toBeInstanceOf(
        OASMockValidationError
      );
      expect(mockHttpClient.listConsumers).not.toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting malformed disconnectConsumer option fields
    Given fractional code, non-string reason, or non-boolean abrupt flags
    When disconnectConsumer is called
    Then it rejects with OASMockValidationError before HTTP
    */
    it.each<[string, IDisconnectOptions]>([
      ['fractional code', { code: 1000.5 }],
      ['string code', { code: '1000' as unknown as number }],
      ['non-string reason', { reason: 1 as unknown as string }],
      ['non-boolean abrupt', { abrupt: 'yes' as unknown as boolean }],
    ])('disconnectConsumer should reject %s', async (_name, options) => {
      const sdk = new MockSDK('http://localhost:19191');

      await expect(sdk.disconnectConsumer('conn-1', options)).rejects.toBeInstanceOf(
        OASMockValidationError
      );
      expect(mockHttpClient.disconnectConsumer).not.toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting malformed getLastRequest options
    Given null, array, string, or unknown-key options
    When getLastRequest is called
    Then it rejects with OASMockValidationError without querying history
    */
    it.each<[string, unknown]>([
      ['null', null],
      ['array', []],
      ['string', 'options'],
      ['unknown key', { unknown: 'value' }],
    ])('getLastRequest should reject %s options', async (_name, options) => {
      const sdk = new MockSDK('http://localhost:19191');

      await expect(sdk.getLastRequest(options as IGetRequestHistoryOptions)).rejects.toBeInstanceOf(
        OASMockValidationError
      );
      expect(mockHttpClient.getRequests).not.toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting invalid order, limit, or offset in getLastRequest
    Given getLastRequest options with an invalid order, limit, or offset
    When getLastRequest is called
    Then it rejects with OASMockValidationError without querying history
    */
    it.each<[string, IGetRequestHistoryOptions]>([
      ['invalid order', { order: 'newest' as unknown as IGetRequestHistoryOptions['order'] }],
      ['zero limit', { limit: 0 }],
      ['limit above max', { limit: 1001 }],
      ['fractional limit', { limit: 1.5 }],
      ['negative offset', { offset: -1 }],
      ['fractional offset', { offset: 1.5 }],
    ])('getLastRequest should reject %s', async (_name, options) => {
      const sdk = new MockSDK('http://localhost:19191');

      await expect(sdk.getLastRequest(options)).rejects.toBeInstanceOf(OASMockValidationError);
      expect(mockHttpClient.getRequests).not.toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting empty and malformed state values before HTTP
    Given an empty map, an invalid winning operator, or non-JSON values
    When sdk.state.set is called
    Then it rejects with OASMockValidationError without calling the HTTP client
    */
    it.each<[string, TStateValues]>([
      ['empty map', {}],
      [
        'invalid winning operator in mixed keys',
        { count: { merge: null as unknown as Record<string, unknown>, append: [] } },
      ],
      ['non-JSON value', { fn: (() => {}) as unknown } as unknown as TStateValues],
    ])('state.set should reject %s', async (_name, values) => {
      const sdk = new MockSDK('http://localhost:19191');

      await expect(sdk.state.set(values)).rejects.toBeInstanceOf(OASMockValidationError);
      expect(mockHttpClient.setStateValues).not.toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting malformed addAsyncExample requests
    Given non-object params, empty channel, invalid protocol, range code, or invalid condition values
    When addAsyncExample is called
    Then it rejects with OASMockValidationError without calling the HTTP client
    */
    it.each<[string, unknown]>([
      ['null params', null],
      ['empty channel', { channel: '', payload: {} }],
      ['invalid protocol', { channel: '/ch', protocol: 'ftp', payload: {} }],
      ['code below range', { channel: '/ch', code: 99, payload: {} }],
      ['code above range', { channel: '/ch', code: 600, payload: {} }],
      ['fractional code', { channel: '/ch', code: 200.5, payload: {} }],
      ['string once', { channel: '/ch', once: 'yes', payload: {} }],
      ['number once', { channel: '/ch', once: 1, payload: {} }],
      ['null once', { channel: '/ch', once: null, payload: {} }],
      ['string validate', { channel: '/ch', validate: 'no', payload: {} }],
      ['number validate', { channel: '/ch', validate: 0, payload: {} }],
      ['null validate', { channel: '/ch', validate: null, payload: {} }],
      [
        'array condition value',
        { channel: '/ch', conditions: { '{$request.body.id}': ['1'] }, payload: {} },
      ],
      ['non-string header value', { channel: '/ch', headers: { 'x-a': 1 }, payload: {} }],
    ])('should reject %s', async (_name, params) => {
      const sdk = new MockSDK('http://localhost:19191');

      await expect(sdk.addAsyncExample(params as IAsyncExampleRequest)).rejects.toBeInstanceOf(
        OASMockValidationError
      );
      expect(mockHttpClient.createExample).not.toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting invalid toConditionKey inputs through the static helper
    Given invalid types or values
    When MockSDK.toConditionKey is called
    Then it throws OASMockValidationError instead of a raw TypeError
    */
    it.each<[string, unknown, unknown]>([
      ['null type', null, 'id'],
      ['empty type', '', 'id'],
      ['null value', 'query', null],
      ['empty value', 'query', ''],
      ['delimiter value', 'query', 'id}'],
    ])('toConditionKey should reject %s', (_name, type, value) => {
      expect(() => MockSDK.toConditionKey(type as string, value as string)).toThrow(
        OASMockValidationError
      );
    });
  });

  describe('malformed server responses', () => {
    /*
    Scenario: Rejecting malformed request history response containers
    Given a primitive response or non-array data field
    When getRequestList is called
    Then it rejects with OASMockApiError instead of a raw TypeError
    */
    it.each<[string, unknown]>([
      ['null response', null],
      ['primitive response', 'oops'],
      ['number response', 42],
      ['array response', []],
      ['object data', { data: {} }],
      ['string data', { data: 'items' }],
    ])('should reject %s', async (_name, response) => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.getRequests).mockResolvedValue(response as never);

      await expect(sdk.getRequestList()).rejects.toBeInstanceOf(OASMockApiError);
    });

    /*
    Scenario: Rejecting malformed request history items
    Given a history response containing null or primitive items
    When getRequestList is called
    Then it rejects with OASMockApiError carrying the malformed item details
    */
    it.each<[string, unknown]>([
      ['null item', null],
      ['number item', 42],
      ['string item', 'item'],
      ['array item', []],
    ])('should reject %s', async (_name, item) => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.getRequests).mockResolvedValue({ data: [item] as never });

      const error = await sdk.getRequestList().catch((reason: unknown) => reason);
      expect(error).toBeInstanceOf(OASMockApiError);
      expect(error).toMatchObject({ details: item });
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
      ['number response', 42],
      ['array response', []],
      ['object consumers', { consumers: {} }],
      ['string consumers', { consumers: 'list' }],
    ])('should reject %s', async (_name, response) => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.listConsumers).mockResolvedValue(response as never);

      await expect(sdk.getConsumerList()).rejects.toBeInstanceOf(OASMockApiError);
    });

    /*
    Scenario: Rejecting malformed consumer items
    Given a consumer response containing null or primitive items
    When getConsumerList is called
    Then it rejects with OASMockApiError carrying the malformed record details
    */
    it.each<[string, unknown]>([
      ['null item', null],
      ['number item', 42],
      ['string item', 'consumer'],
    ])('should reject %s', async (_name, item) => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.listConsumers).mockResolvedValue({
        consumers: [item] as never,
      });

      const error = await sdk.getConsumerList().catch((reason: unknown) => reason);
      expect(error).toBeInstanceOf(OASMockApiError);
      expect(error).toMatchObject({ details: item });
    });

    /*
    Scenario: Rejecting non-string example IDs from the server
    Given createExample success responses with a numeric or empty id
    When setExample is called
    Then it rejects with OASMockApiError about the missing ID
    */
    it.each<[string, unknown]>([
      ['number id', { success: true, id: 123 }],
      ['empty id', { success: true, id: '' }],
      ['whitespace id', { success: true, id: '   ' }],
      ['null id', { success: true, id: null }],
    ])('should reject %s', async (_name, response) => {
      const sdk = new MockSDK('http://localhost:19191');
      const store = storeOf(sdk);
      vi.mocked(mockHttpClient.createExample).mockResolvedValue(response as never);

      const error = await sdk
        .setExample({ path: '/test' }, { code: 200 })
        .catch((reason: unknown) => reason);
      expect(error).toBeInstanceOf(OASMockApiError);
      expect(error).toMatchObject({
        message: 'Example created but no ID returned',
        details: response,
      });
      expect(store.add).not.toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting primitive action responses
    Given state and event action endpoints return primitive data
    When their facade methods are called
    Then they reject with OASMockApiError instead of treating the value as success
    */
    it('state.set should reject primitive responses', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.setStateValues).mockResolvedValue('ok' as never);

      await expect(sdk.state.set({ a: 1 })).rejects.toBeInstanceOf(OASMockApiError);
      expect(mockHttpClient.setStateValues).toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting primitive fireEvent responses
    Given the fireEvent endpoint returns a numeric response value
    When fireEvent is called
    Then it rejects with OASMockApiError instead of treating the value as success
    */
    it('fireEvent should reject primitive responses', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.fireEvent).mockResolvedValue(42 as never);

      await expect(sdk.fireEvent('user.created')).rejects.toBeInstanceOf(OASMockApiError);
      expect(mockHttpClient.fireEvent).toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting malformed state snapshot responses
    Given state.list receives a primitive, non-object data, or non-object namespace value
    When sdk.state.list is called
    Then it rejects with OASMockApiError
    */
    it.each<[string, unknown]>([
      ['null response', null],
      ['primitive response', 'oops'],
      ['array response', []],
      ['array data', { data: [] }],
      ['primitive namespace value', { data: { v1: 'not-an-object' } }],
      ['array namespace value', { data: { v1: [] } }],
    ])('state.list should reject %s', async (_name, response) => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.listState).mockResolvedValue(response as never);

      await expect(sdk.state.list()).rejects.toBeInstanceOf(OASMockApiError);
    });

    /*
    Scenario: Rejecting malformed state namespace responses
    Given state.get receives a primitive or non-object data
    When sdk.state.get is called
    Then it rejects with OASMockApiError
    */
    it.each<[string, unknown]>([
      ['null response', null],
      ['primitive response', 42],
      ['array response', []],
      ['array data', { data: [] }],
      ['string data', { data: 'state' }],
    ])('state.get should reject %s', async (_name, response) => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.getStateNamespace).mockResolvedValue(response as never);

      await expect(sdk.state.get('v1')).rejects.toBeInstanceOf(OASMockApiError);
    });
  });

  describe('unknown option key rejection', () => {
    /*
    Scenario: Rejecting unknown clearExamples option keys before cleanup
    Given cleanup options with an unknown key, optionally mapped to undefined
    When clearExamples is called
    Then it rejects before deleting examples or mutating the ledger
    */
    it.each<[string, Record<string, unknown>]>([
      ['unknown key', { batchSize: 2, typo: true }],
      ['unknown key with undefined value', { timeout: 50, typo: undefined }],
    ])('clearExamples should reject %s', async (_name, options) => {
      const sdk = new MockSDK('http://localhost:19191');
      const store = storeOf(sdk);
      store.snapshotIds.push('kept');

      await expect(sdk.clearExamples(options as unknown as IClearExamplesOptions)).rejects.toThrow(
        /Unknown cleanup option key: "typo"\. Allowed keys: batchSize/
      );
      expect(mockHttpClient.deleteExample).not.toHaveBeenCalled();
      expect(store.remove).not.toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting unknown sync response data keys before HTTP
    Given response data with an unknown key, optionally mapped to undefined
    When setExample is called
    Then it rejects before creating an example
    */
    it.each<[string, Record<string, unknown>]>([
      ['unknown key', { body: {}, typo: true }],
      ['unknown key with undefined value', { body: {}, typo: undefined }],
    ])('setExample should reject %s', async (_name, responseData) => {
      const sdk = new MockSDK('http://localhost:19191');

      await expect(
        sdk.setExample({ path: '/test' }, responseData as unknown as IResponseData)
      ).rejects.toThrow(/Unknown response data key: "typo"\. Allowed keys: once, validate/);
      expect(mockHttpClient.createExample).not.toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting unknown fireEvent option keys before HTTP
    Given event options with an unknown key, optionally mapped to undefined
    When fireEvent is called
    Then it rejects before firing the event
    */
    it.each<[string, Record<string, unknown>]>([
      ['unknown key', { payload: {}, typo: true }],
      ['unknown key with undefined value', { payload: {}, typo: undefined }],
    ])('fireEvent should reject %s', async (_name, options) => {
      const sdk = new MockSDK('http://localhost:19191');

      await expect(
        sdk.fireEvent('user.created', options as unknown as IFireEventOptions)
      ).rejects.toThrow(/Unknown event option key: "typo"\. Allowed keys: payload, delay, global/);
      expect(mockHttpClient.fireEvent).not.toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting unknown pushToChannel option keys before HTTP
    Given push options with an unknown key, optionally mapped to undefined
    When pushToChannel is called
    Then it rejects before posting the message
    */
    it.each<[string, Record<string, unknown>]>([
      ['unknown key', { payload: {}, typo: true }],
      ['unknown key with undefined value', { payload: {}, typo: undefined }],
    ])('pushToChannel should reject %s', async (_name, options) => {
      const sdk = new MockSDK('http://localhost:19191');

      await expect(
        sdk.pushToChannel('/ch', options as unknown as IPushMessageOptions)
      ).rejects.toThrow(
        /Unknown push message option key: "typo"\. Allowed keys: connectionId, payload, delay/
      );
      expect(mockHttpClient.postMessage).not.toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting unknown disconnectConsumer option keys before HTTP
    Given disconnect options with an unknown key, optionally mapped to undefined
    When disconnectConsumer is called
    Then it rejects before disconnecting the consumer
    */
    it.each<[string, Record<string, unknown>]>([
      ['unknown key', { abrupt: true, typo: true }],
      ['unknown key with undefined value', { abrupt: true, typo: undefined }],
    ])('disconnectConsumer should reject %s', async (_name, options) => {
      const sdk = new MockSDK('http://localhost:19191');

      await expect(
        sdk.disconnectConsumer('conn-1', options as unknown as IDisconnectOptions)
      ).rejects.toThrow(/Unknown disconnect option key: "typo"\. Allowed keys: code, reason/);
      expect(mockHttpClient.disconnectConsumer).not.toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting unknown addAsyncExample top-level keys before HTTP
    Given async example params with an unknown top-level key
    When addAsyncExample is called
    Then it rejects before creating the example
    */
    it.each<[string, Record<string, unknown>]>([
      ['unknown key', { channel: '/ch', payload: {}, typo: true }],
      ['unknown key with undefined value', { channel: '/ch', payload: {}, typo: undefined }],
    ])('addAsyncExample should reject %s', async (_name, params) => {
      const sdk = new MockSDK('http://localhost:19191');

      await expect(sdk.addAsyncExample(params as unknown as IAsyncExampleRequest)).rejects.toThrow(
        /Unknown async example request key: "typo"\. Allowed keys: .*kind/
      );
      expect(mockHttpClient.createExample).not.toHaveBeenCalled();
    });

    /*
    Scenario: Omitting the client-side kind discriminator from async wire payloads
    Given addAsyncExample params with an explicit event kind and event conditions
    When addAsyncExample is called
    Then the wire payload is mapped without kind
    */
    it('addAsyncExample should omit kind from the wire payload', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.createExample).mockResolvedValue({
        success: true,
        id: 'async-1',
      });

      await sdk.addAsyncExample({
        channel: '/ch',
        protocol: 'ws',
        kind: 'event',
        conditions: { '{$event.name}': 'user.created' },
        payload: { ok: true },
      });

      expect(mockHttpClient.createExample).toHaveBeenCalledWith({
        channel: '/ch',
        protocol: 'ws',
        conditions: { '{$event.name}': 'user.created' },
        response: { code: 200, body: { ok: true } },
      });
      expect(mockHttpClient.createExample).not.toHaveBeenCalledWith(
        expect.objectContaining({ kind: expect.anything() })
      );
    });
  });
});
