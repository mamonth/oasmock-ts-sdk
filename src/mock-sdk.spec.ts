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
  IClearExamplesOptions,
  IEventEnvelope,
  IMockSDKOptions,
  IRequestEnvelope,
  IStreamFilters,
  TStateValues,
  WebSocketLike,
} from './types';

class FakeStreamSocket implements WebSocketLike {
  closed = false;
  private readonly listeners = new Map<string, Set<(event: unknown) => void>>();

  constructor(readonly url: string) {}

  addEventListener(type: string, listener: (event: unknown) => void): void {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
  }

  close(): void {
    this.closed = true;
  }

  emitMessage(envelope: unknown): void {
    this.emitRaw(JSON.stringify(envelope));
  }

  emitRaw(data: unknown): void {
    for (const listener of this.listeners.get('message') ?? []) {
      listener({ data });
    }
  }
}

function createStreamSocketFactory() {
  const sockets: FakeStreamSocket[] = [];
  const wsFactory = vi.fn((url: string) => {
    const socket = new FakeStreamSocket(url);
    sockets.push(socket);
    return socket;
  });
  return { sockets, wsFactory };
}

const { mockCreateHttpClient, mockExampleIdStore } = vi.hoisted(() => ({
  mockCreateHttpClient: vi.fn(),
  mockExampleIdStore: vi.fn(),
}));

vi.mock('./client/http', () => ({
  createHttpClient: mockCreateHttpClient,
}));

vi.mock('./internal/example-id-store', () => ({
  ExampleIdStore: mockExampleIdStore,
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
  snapshot: string[];
  size: number;
  has: ReturnType<typeof vi.fn>;
  add: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
  reset: ReturnType<typeof vi.fn>;
  [Symbol.iterator](): IterableIterator<string>;
}

function createExampleIdStoreStub(): IExampleIdStoreStub {
  const snapshot: string[] = [];

  return {
    snapshot,
    size: 0,
    has: vi.fn(),
    add: vi.fn(),
    remove: vi.fn(),
    reset: vi.fn(),
    [Symbol.iterator]: () => snapshot[Symbol.iterator](),
  };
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
    Scenario: Creating query parameter condition key
    Given condition type 'query' and value 'id'
    When toConditionKey is called
    Then returns runtime expression {$request.query.id}
    */
    it('should create request query condition key', () => {
      expect(MockSDK.toConditionKey('query', 'id')).toBe('{$request.query.id}');
    });

    /*
    Scenario: Creating header condition key
    Given condition type 'header' and value 'authorization'
    When toConditionKey is called
    Then returns runtime expression {$request.header.authorization}
    */
    it('should create request header condition key', () => {
      expect(MockSDK.toConditionKey('header', 'authorization')).toBe(
        '{$request.header.authorization}'
      );
    });

    /*
    Scenario: Creating cookie condition key
    Given condition type 'cookie' and value 'session'
    When toConditionKey is called
    Then returns runtime expression {$request.cookie.session}
    */
    it('should create request cookie condition key', () => {
      expect(MockSDK.toConditionKey('cookie', 'session')).toBe('{$request.cookie.session}');
    });

    /*
    Scenario: Creating path parameter condition key
    Given condition type 'path' and value 'userId'
    When toConditionKey is called
    Then returns runtime expression {$request.path.userId}
    */
    it('should create request path condition key', () => {
      expect(MockSDK.toConditionKey('path', 'userId')).toBe('{$request.path.userId}');
    });

    /*
    Scenario: Creating body field condition key
    Given condition type 'body' and value 'field'
    When toConditionKey is called
    Then returns runtime expression {$request.body.field}
    */
    it('should create request body condition key', () => {
      expect(MockSDK.toConditionKey('body', 'field')).toBe('{$request.body.field}');
    });

    /*
    Scenario: Creating state variable condition key
    Given condition type 'state' and value 'counter'
    When toConditionKey is called
    Then returns runtime expression {$state.counter}
    */
    it('should create state condition key', () => {
      expect(MockSDK.toConditionKey('state', 'counter')).toBe('{$state.counter}');
    });

    /*
    Scenario: Creating environment variable condition key
    Given condition type 'env' and value 'API_KEY'
    When toConditionKey is called
    Then returns runtime expression {$env.API_KEY}
    */
    it('should create env condition key', () => {
      expect(MockSDK.toConditionKey('env', 'API_KEY')).toBe('{$env.API_KEY}');
    });

    /*
    Scenario: Handling invalid condition type
    Given invalid condition type 'invalid' and value 'value'
    When toConditionKey is called
    Then throws error with informative message
    */
    it('should throw error for invalid condition type', () => {
      expect(() => MockSDK.toConditionKey('invalid', 'value')).toThrow(
        'Invalid condition type: invalid. Must be one of: path, query, header, cookie, body, state, env'
      );
    });

    /*
    Scenario: Case-insensitive condition type handling
    Given uppercase condition type 'QUERY' and value 'id'
    When toConditionKey is called
    Then returns correct runtime expression {$request.query.id}
    */
    it('should be case-insensitive for type', () => {
      expect(MockSDK.toConditionKey('QUERY', 'id')).toBe('{$request.query.id}');
    });
  });

  describe('constructor', () => {
    /*
    Scenario: Creating SDK instance with base URL
    Given a base URL without trailing slash
    When MockSDK constructor is called
    Then creates HTTP client with the same URL (normalization happens later)
    */
    it('should create http client with normalized base URL', () => {
      new MockSDK('http://localhost:19191');
      expect(createHttpClient).toHaveBeenCalledWith('http://localhost:19191');
    });

    /*
    Scenario: Creating SDK instance with trailing slash URL
    Given a base URL with trailing slash
    When MockSDK constructor is called
    Then creates HTTP client with the same URL (preserving slash)
    */
    it('should normalize base URL with trailing slash', () => {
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
    Then returns MockSDKRequest builder with path only (method defaults later)
    */
    it('should default method to GET', () => {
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
    Scenario: Rejecting malformed history metadata
    Given history items with invalid method, protocol, or direction values
    When getRequestList is called
    Then it throws an OASMockApiError carrying the malformed item as details
    */
    it.each<[string, Record<string, unknown>, string]>([
      ['method', { method: 'BAD' }, 'Invalid request history method: BAD'],
      ['protocol', { protocol: 'ftp' }, 'Invalid request history protocol: ftp'],
      ['direction', { direction: 'sideways' }, 'Invalid request history direction: sideways'],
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

  describe('toConditionKey (async contexts)', () => {
    /*
    Scenario: Creating event identity condition key
    Given condition type 'event' and value 'name'
    When toConditionKey is called
    Then returns runtime expression {$event.name}
    */
    it('should create event name condition key', () => {
      expect(MockSDK.toConditionKey('event', 'name')).toBe('{$event.name}');
    });

    /*
    Scenario: Creating event data condition key
    Given condition type 'event' and value 'data'
    When toConditionKey is called
    Then returns runtime expression {$event.data}
    */
    it('should create event data condition key', () => {
      expect(MockSDK.toConditionKey('event', 'data')).toBe('{$event.data}');
    });

    /*
    Scenario: Creating connection recipient condition key
    Given condition type 'connection' and value 'id'
    When toConditionKey is called
    Then returns runtime expression {$connection.id}
    */
    it('should create connection condition key', () => {
      expect(MockSDK.toConditionKey('connection', 'id')).toBe('{$connection.id}');
    });

    /*
    Scenario: Creating message reply condition key
    Given condition type 'message' and value 'field'
    When toConditionKey is called
    Then returns runtime expression {$message.field}
    */
    it('should create message condition key', () => {
      expect(MockSDK.toConditionKey('message', 'field')).toBe('{$message.field}');
    });

    /*
    Scenario: Creating channel reply condition key
    Given condition type 'channel' and value 'address'
    When toConditionKey is called
    Then returns runtime expression {$channel.address}
    */
    it('should create channel condition key', () => {
      expect(MockSDK.toConditionKey('channel', 'address')).toBe('{$channel.address}');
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

      const calledWith = vi.mocked(mockHttpClient.createExample).mock.calls[0]?.[0];
      expect(calledWith?.delay).toBe(250);
      expect(calledWith?.ttl).toBe(60);
      expect(calledWith?.drop).toBe('reset');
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
    ])('should reject %s', async (_name, conditions, protocol, message) => {
      const sdk = new MockSDK('http://localhost:19191');

      await expect(
        sdk.addAsyncExample({ channel: '/ch', protocol, conditions, payload: {} })
      ).rejects.toThrow(message);
      expect(mockHttpClient.createExample).not.toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting invalid conditions through event and reply builders
    Given builders that accumulate invalid event or reply conditions
    When push or respondWith calls addAsyncExample
    Then the same validation errors occur before any HTTP request
    */
    it('should reject invalid conditions through builders via addAsyncExample', async () => {
      const sdk = new MockSDK('http://localhost:19191');

      await expect(
        sdk
          .asyncChannel('/ch')
          .onEvent('user.created')
          .withConditions({ '{$message.payload.kind}': 'ping' })
          .push({})
      ).rejects.toThrow('Event examples cannot mix reply contexts');
      await expect(
        sdk.asyncChannel('/ch').onEvent('order-{$state.tenant}').push({})
      ).rejects.toThrow('Event name must be a literal string without {$...} templates');
      await expect(
        sdk
          .asyncChannel('/ch')
          .onReply()
          .withConditions({ static: 'value' })
          .respondWith({ body: {} })
      ).rejects.toThrow('Reply conditions must reference a reply context');
      await expect(
        sdk
          .asyncChannel('/ch', 'http')
          .onReply()
          .withConditions({
            '{$request.body.id}': '1',
            '{$connection.id}': 'conn-1',
          })
          .respondWith({ body: {} })
      ).rejects.toThrow(
        'Connection conditions ({$connection.*}) are not supported on HTTP targets'
      );
      expect(mockHttpClient.createExample).not.toHaveBeenCalled();
    });

    /*
    Scenario: Producing equivalent wire data from builders and addAsyncExample
    Given an event builder and a reply builder with raw durations and options
    When each path reaches addAsyncExample
    Then both send the same normalized createExample request as the low-level API
    */
    it('should produce equivalent wire data from builder and low-level requests', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.createExample).mockResolvedValue({
        success: true,
        id: 'async-1',
      });

      await sdk
        .asyncChannel('/ch')
        .onEvent('user.created')
        .withConditions({ '{$connection.id}': 'conn-1' })
        .withDelay('1s')
        .push({ ok: true }, { ttl: '10s', validate: false });
      const eventBuilderRequest = vi.mocked(mockHttpClient.createExample).mock.calls[0]?.[0];
      vi.mocked(mockHttpClient.createExample).mockClear();

      await sdk.addAsyncExample({
        channel: '/ch',
        protocol: 'ws',
        conditions: {
          '{$event.name}': 'user.created',
          '{$connection.id}': 'conn-1',
        },
        delay: '1s',
        ttl: '10s',
        validate: false,
        payload: { ok: true },
      });
      const eventLowLevelRequest = vi.mocked(mockHttpClient.createExample).mock.calls[0]?.[0];
      vi.mocked(mockHttpClient.createExample).mockClear();

      await sdk
        .asyncChannel('/ch', 'http')
        .onReply()
        .withConditions({ '{$request.body.id}': '1' })
        .withDelay('250ms')
        .withDrop('close')
        .respondWith({
          code: 201,
          headers: { 'x-reply': '1' },
          body: { ok: true },
          ttl: 10,
          validate: false,
        });
      const replyBuilderRequest = vi.mocked(mockHttpClient.createExample).mock.calls[0]?.[0];
      vi.mocked(mockHttpClient.createExample).mockClear();

      await sdk.addAsyncExample({
        channel: '/ch',
        protocol: 'http',
        conditions: { '{$request.body.id}': '1' },
        delay: '250ms',
        code: 201,
        headers: { 'x-reply': '1' },
        drop: 'close',
        ttl: 10,
        validate: false,
        payload: { ok: true },
      });
      const replyLowLevelRequest = vi.mocked(mockHttpClient.createExample).mock.calls[0]?.[0];

      expect(eventBuilderRequest).toEqual(eventLowLevelRequest);
      expect(replyBuilderRequest).toEqual(replyLowLevelRequest);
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
    Then the scope uses the inherited factory
    */
    it('should inherit the WebSocket factory', () => {
      const wsFactory = vi.fn().mockReturnValue({
        addEventListener: vi.fn(),
        close: vi.fn(),
      });
      const sdk = new MockSDK('https://example.com', { wsFactory });

      const off = sdk.createScope().on('push', () => {});

      expect(wsFactory).toHaveBeenCalledWith('wss://example.com/_mock/stream?types=push');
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
      store.snapshot.push('a', 'b');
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
      store.snapshot.push('bad');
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
      store.snapshot.push('flaky');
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
      store.snapshot.push('a');

      let resolveDelete = () => {};
      vi.mocked(mockHttpClient.deleteExample).mockImplementation(
        () =>
          new Promise<DeleteResult>((resolve) => {
            resolveDelete = () => resolve({ status: 200, error: undefined });
          })
      );

      const cleanup = sdk.clearExamples();
      store.snapshot.push('late');
      resolveDelete();
      const result = await cleanup;

      expect(result).toEqual({ deleted: ['a'] });
      expect(store.remove).toHaveBeenCalledWith('a');
      expect(store.remove).not.toHaveBeenCalledWith('late');
    });

    /*
    Scenario: Respecting the concurrency limit
    Given three tracked IDs and a concurrency of two
    When clearExamples runs
    Then only two deletes are in flight before the next batch starts
    */
    it('should respect the concurrency limit', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      storeOf(sdk).snapshot.push('a', 'b', 'c');
      const resolvers: Array<() => void> = [];
      vi.mocked(mockHttpClient.deleteExample).mockImplementation(
        () =>
          new Promise<DeleteResult>((resolve) => {
            resolvers.push(() => resolve({ status: 200, error: undefined }));
          })
      );

      const cleanup = sdk.clearExamples({ concurrency: 2 });
      expect(mockHttpClient.deleteExample).toHaveBeenCalledTimes(2);

      resolvers[0]?.();
      resolvers[1]?.();
      await vi.waitFor(() => expect(mockHttpClient.deleteExample).toHaveBeenCalledTimes(3));

      resolvers[2]?.();
      const result = await cleanup;

      expect(result).toEqual({ deleted: ['a', 'b', 'c'] });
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
      store.snapshot.push('hung');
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
      store.snapshot.push('ok', 'bad');
      vi.mocked(mockHttpClient.deleteExample).mockImplementation((id) =>
        id === 'bad'
          ? Promise.reject(new Error('boom'))
          : Promise.resolve({ status: 200, error: undefined })
      );

      const reason = await sdk.clearExamples({ concurrency: 1 }).catch((item: unknown) => item);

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
      store.snapshot.push('bad');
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
    Given a non-positive or malformed concurrency or timeout
    When clearExamples runs
    Then it rejects without issuing any delete and keeps the ledger intact
    */
    it.each<[string, IClearExamplesOptions, string]>([
      ['zero concurrency', { concurrency: 0 }, 'concurrency must be a positive integer'],
      ['fractional concurrency', { concurrency: 1.5 }, 'concurrency must be a positive integer'],
      ['zero timeout', { timeout: 0 }, 'timeout must be a positive integer'],
      ['zero duration', { timeout: '0ms' }, 'timeout must be a positive integer'],
      ['malformed duration', { timeout: 'soon' }, 'Invalid duration: soon'],
      ['numeric timeout over max', { timeout: 2_147_483_648 }, 'timeout must not exceed'],
      ['string timeout over max', { timeout: '2147483648ms' }, 'timeout must not exceed'],
    ])('should reject %s', async (_name, options, message) => {
      const sdk = new MockSDK('http://localhost:19191');
      const store = storeOf(sdk);
      store.snapshot.push('kept');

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
      storeOf(sdk).snapshot.push('a');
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

      override createScope(options?: IMockSDKOptions): MockSDK {
        const scope = super.createScope(options);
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
      const { sockets, wsFactory } = createStreamSocketFactory();
      const sdk = new MockSDK('http://localhost:19191', { wsFactory });
      vi.mocked(mockHttpClient.deleteExample).mockResolvedValue({
        status: 200,
        error: undefined,
      });

      const result = await sdk.runInScope(async (scope) => {
        storeOf(scope).snapshot.push('scoped');
        scope.onType('push', () => {});
        return 42;
      });

      expect(result).toBe(42);
      expect(mockHttpClient.deleteExample).toHaveBeenCalledWith('scoped', expect.any(AbortSignal));
      expect(sockets).toHaveLength(1);
      expect(sockets[0]?.closed).toBe(true);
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
          storeOf(scope).snapshot.push('tracked');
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
      const { sockets, wsFactory } = createStreamSocketFactory();
      const cleanupError = new Error('cleanup failed');
      const sdk = new CleanupErrorMockSDK('http://localhost:19191', cleanupError, { wsFactory });

      const outcome = await sdk
        .runInScope((scope) => {
          scope.onType('push', () => {});
          return 'ok';
        })
        .catch((reason: unknown) => reason);

      expect(outcome).toBe(cleanupError);
      expect(sockets).toHaveLength(1);
      expect(sockets[0]?.closed).toBe(true);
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
    Scenario: Creating async channel facade
    Given an address
    When asyncChannel is called
    Then returns a channel bound to that address with default ws protocol
    */
    it('should create channel with default protocol', () => {
      const sdk = new MockSDK('http://localhost:19191');
      const channel = sdk.asyncChannel('/schema-prefix/user/updates');

      expect(channel).toMatchObject({ channel: '/schema-prefix/user/updates', protocol: 'ws' });
      expect(typeof channel.onEvent).toBe('function');
      expect(typeof channel.onInterval).toBe('function');
      expect(typeof channel.push).toBe('function');
    });

    /*
    Scenario: Creating an async channel facade bound to a SignalR hub
    Given an address and the signalr protocol
    When asyncChannel is called
    Then returns a channel bound to that address with the signalr protocol
    */
    it('should create channel with signalr protocol', () => {
      const sdk = new MockSDK('http://localhost:19191');
      const channel = sdk.asyncChannel('/qoden/OpenOrders', 'signalr');

      expect(channel).toMatchObject({ channel: '/qoden/OpenOrders', protocol: 'signalr' });
    });

    /*
    Scenario: Publishing instantly via channel
    Given a channel
    When channel.push is called
    Then pushes broadcast message via http client
    */
    it('should push via channel facade', async () => {
      const sdk = new MockSDK('http://localhost:19191');
      vi.mocked(mockHttpClient.postMessage).mockResolvedValue({ success: true });

      await sdk.asyncChannel('/schema-prefix/user/updates').push({ now: true });

      expect(mockHttpClient.postMessage).toHaveBeenCalledWith({
        channel: '/schema-prefix/user/updates',
        payload: { now: true },
      });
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
      ['non-numeric increment', { count: { increment: '1' as unknown as number } }],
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
    Scenario: Subscribing with a filter object
    Given types and protocols filters
    When sdk.on is called with a filter object
    Then opens the stream with projected connect-time query parameters
    */
    it('should subscribe with a filter object', () => {
      const wsFactory = vi.fn().mockReturnValue({
        addEventListener: vi.fn(),
        close: vi.fn(),
      });
      const sdk = new MockSDK('https://example.com', { wsFactory });
      const handler = vi.fn();

      const off = sdk.on({ types: ['request', 'response'], protocols: 'http' }, handler);

      expect(wsFactory).toHaveBeenCalledWith(
        'wss://example.com/_mock/stream?types=request.*,response.*&protocols=http'
      );
      off();
    });

    /*
    Scenario: Capturing request context for response-only subscriptions
    Given a response subscription with method filters
    When sdk.on opens the stream
    Then the connect-time types union includes request capture
    */
    it('should include request capture for response-only subscriptions', () => {
      const wsFactory = vi.fn().mockReturnValue({
        addEventListener: vi.fn(),
        close: vi.fn(),
      });
      const sdk = new MockSDK('https://example.com', { wsFactory });

      const off = sdk.on({ types: 'response', methods: ['GET', 'POST'] }, () => {});

      expect(wsFactory).toHaveBeenCalledWith(
        'wss://example.com/_mock/stream?types=response.*,request.*&methods=GET,POST'
      );
      off();
    });

    /*
    Scenario: Rejecting invalid stream filter values before connecting
    Given an invalid protocol filter
    When sdk.on is called
    Then throws without opening a socket
    */
    it('should validate protocols before connecting', () => {
      const wsFactory = vi.fn();
      const sdk = new MockSDK('http://localhost:19191', { wsFactory });

      expect(() => sdk.on({ types: 'request', protocols: 'ftp' as 'http' }, () => {})).toThrow(
        'Invalid protocol filter: ftp'
      );
      expect(wsFactory).not.toHaveBeenCalled();
    });
  });

  describe('stream subscription selectors', () => {
    /*
    Scenario: Subscribing to request envelopes by type
    Given a management stream with a fake socket
    When sdk.onType('request') is called and a request envelope arrives
    Then the socket opens with types=request.* and the handler receives the typed request envelope
    */
    it('should subscribe to request envelopes with onType', () => {
      const { sockets, wsFactory } = createStreamSocketFactory();
      const sdk = new MockSDK('https://example.com', { wsFactory });
      const received: Array<IRequestEnvelope['request']> = [];

      const off = sdk.onType('request', (envelope) => {
        received.push(envelope.request);
      });
      sockets[0]?.emitMessage({
        type: 'request',
        ts: 1,
        request: { action: 'accepted', requestId: 'r-1' },
      });

      expect(wsFactory).toHaveBeenCalledWith('wss://example.com/_mock/stream?types=request.*');
      expect(received).toEqual([{ action: 'accepted', requestId: 'r-1' }]);
      off();
    });

    /*
    Scenario: Subscribing to the subscribed control frame by type
    Given a management stream with a fake socket
    When sdk.onType('subscribed') is called and the control frame arrives
    Then the socket opens with types=subscribed and the handler receives the control frame
    */
    it('should subscribe to the subscribed control frame with onType', () => {
      const { sockets, wsFactory } = createStreamSocketFactory();
      const sdk = new MockSDK('https://example.com', { wsFactory });
      const handler = vi.fn();

      const off = sdk.onType('subscribed', handler);
      sockets[0]?.emitMessage({ type: 'subscribed', ts: 1 });

      expect(wsFactory).toHaveBeenCalledWith('wss://example.com/_mock/stream?types=subscribed');
      expect(handler).toHaveBeenCalledWith(expect.objectContaining({ type: 'subscribed' }));
      off();
    });

    /*
    Scenario: Treating a reserved-looking event name as an event by onEvent
    Given a management stream with a fake socket
    When sdk.onEvent('request') is called
    Then the socket opens with events=request and types=event rather than domain selection
    */
    it('should subscribe to the request event name with onEvent', () => {
      const { wsFactory } = createStreamSocketFactory();
      const sdk = new MockSDK('https://example.com', { wsFactory });
      const handler = vi.fn<(envelope: IEventEnvelope) => void>();

      const off = sdk.onEvent('request', handler);

      expect(wsFactory).toHaveBeenCalledWith(
        'wss://example.com/_mock/stream?events=request&types=event'
      );
      off();
    });

    /*
    Scenario: Normalizing an empty event selector to the wildcard
    Given a management stream with a fake socket
    When sdk.onEvent('') is called
    Then the socket opens as an all-events subscription without an events query parameter
    */
    it('should normalize an empty event selector to wildcard', () => {
      const { sockets, wsFactory } = createStreamSocketFactory();
      const sdk = new MockSDK('https://example.com', { wsFactory });
      const handler = vi.fn<(envelope: IEventEnvelope) => void>();

      const off = sdk.onEvent('', handler);
      sockets[0]?.emitMessage({ type: 'event', ts: 1, event: { name: 'any.event' } });

      expect(wsFactory).toHaveBeenCalledWith('wss://example.com/_mock/stream?types=event');
      expect(handler).toHaveBeenCalledWith(expect.objectContaining({ type: 'event' }));
      off();
    });

    /*
    Scenario: Keeping the legacy push selector
    Given a management stream with a fake socket
    When sdk.on('push') is called
    Then the socket opens with types=push
    */
    it('should keep the legacy push selector', () => {
      const { wsFactory } = createStreamSocketFactory();
      const sdk = new MockSDK('https://example.com', { wsFactory });

      const off = sdk.on('push', () => {});

      expect(wsFactory).toHaveBeenCalledWith('wss://example.com/_mock/stream?types=push');
      off();
    });

    /*
    Scenario: Ignoring supplied types on onEvent
    Given options with merged filters plus a runtime-supplied types value
    When sdk.onEvent is called with an event name
    Then the socket query contains the event name, types=event only, and merged filters
    */
    it('should merge options on onEvent while ignoring supplied types', () => {
      const { wsFactory } = createStreamSocketFactory();
      const sdk = new MockSDK('https://example.com', { wsFactory });
      const options: IStreamFilters = {
        methods: ['POST'],
        pathPrefixes: '/orders',
        protocols: 'http',
        types: 'request',
      };

      const off = sdk.onEvent('user.created', () => {}, options);

      expect(wsFactory).toHaveBeenCalledWith(
        'wss://example.com/_mock/stream?events=user.created&types=event&methods=POST&path_prefixes=%2Forders&protocols=http'
      );
      off();
    });

    /*
    Scenario: Merging filters on onType
    Given methods, pathPrefixes, and protocols options
    When sdk.onType is called for request envelopes
    Then the socket query contains request.* and the merged filters
    */
    it('should merge options on onType', () => {
      const { wsFactory } = createStreamSocketFactory();
      const sdk = new MockSDK('https://example.com', { wsFactory });

      const off = sdk.onType('request', () => {}, {
        methods: ['GET'],
        pathPrefixes: '/orders',
        protocols: 'http',
      });

      expect(wsFactory).toHaveBeenCalledWith(
        'wss://example.com/_mock/stream?types=request.*&methods=GET&path_prefixes=%2Forders&protocols=http'
      );
      off();
    });

    /*
    Scenario: Ignoring supplied types on onType
    Given runtime-supplied extra types alongside valid options
    When sdk.onType('request') is called
    Then the socket opens with types=request.* only and response envelopes are not delivered
    */
    it('should ignore supplied types on onType', () => {
      const { sockets, wsFactory } = createStreamSocketFactory();
      const sdk = new MockSDK('https://example.com', { wsFactory });
      const handler = vi.fn();
      const options: IStreamFilters = { methods: 'POST', types: ['response'] };

      const off = sdk.onType('request', handler, options);

      expect(wsFactory).toHaveBeenCalledWith(
        'wss://example.com/_mock/stream?types=request.*&methods=POST'
      );
      sockets[0]?.emitMessage({
        type: 'response',
        ts: 1,
        response: { action: 'sent', requestId: 'r-1', statusCode: 200 },
      });
      expect(handler).not.toHaveBeenCalled();
      off();
    });

    /*
    Scenario: Ignoring supplied types on legacy on selector
    Given runtime-supplied extra types on a legacy selector call
    When sdk.on('push', handler, options) is called
    Then the socket opens with types=push only
    */
    it('should ignore supplied types on legacy on selector', () => {
      const { wsFactory } = createStreamSocketFactory();
      const sdk = new MockSDK('https://example.com', { wsFactory });
      const options: IStreamFilters = { types: 'request', methods: 'POST' };

      const off = sdk.on('push', () => {}, options);

      expect(wsFactory).toHaveBeenCalledWith(
        'wss://example.com/_mock/stream?types=push&methods=POST'
      );
      off();
    });

    /*
    Scenario: Ignoring supplied types on event-name string on selector
    Given runtime-supplied extra types on a non-legacy string selector call
    When sdk.on('user.created', handler, options) is called
    Then the socket opens with events=user.created&types=event only
    */
    it('should ignore supplied types on event string on selector', () => {
      const { wsFactory } = createStreamSocketFactory();
      const sdk = new MockSDK('https://example.com', { wsFactory });
      const options: IStreamFilters = { types: 'response', methods: 'POST' };

      const off = sdk.on('user.created', () => {}, options);

      expect(wsFactory).toHaveBeenCalledWith(
        'wss://example.com/_mock/stream?events=user.created&types=event&methods=POST'
      );
      off();
    });

    /*
    Scenario: Rejecting invalid protocols on onType
    Given an invalid protocol filter
    When sdk.onType is called
    Then it throws before opening a socket
    */
    it('should validate protocols on onType before connecting', () => {
      const wsFactory = vi.fn();
      const sdk = new MockSDK('http://localhost:19191', { wsFactory });

      expect(() => sdk.onType('request', () => {}, { protocols: 'ftp' as 'http' })).toThrow(
        'Invalid protocol filter: ftp'
      );
      expect(wsFactory).not.toHaveBeenCalled();
    });

    /*
    Scenario: Rejecting invalid protocols on onEvent
    Given an invalid protocol filter
    When sdk.onEvent is called
    Then it throws before opening a socket
    */
    it('should validate protocols on onEvent before connecting', () => {
      const wsFactory = vi.fn();
      const sdk = new MockSDK('http://localhost:19191', { wsFactory });

      expect(() => sdk.onEvent('user.created', () => {}, { protocols: 'ftp' as 'http' })).toThrow(
        'Invalid protocol filter: ftp'
      );
      expect(wsFactory).not.toHaveBeenCalled();
    });
  });

  describe('typed on filter overloads', () => {
    /*
    Scenario: Inferring a request envelope from a scalar types filter
    Given a management stream with a fake socket
    When sdk.on is called with types 'request'
    Then the handler receives the typed request envelope
    */
    it('should infer a request envelope from scalar types filter', () => {
      const { sockets, wsFactory } = createStreamSocketFactory();
      const sdk = new MockSDK('https://example.com', { wsFactory });
      const received: Array<IRequestEnvelope['request']> = [];

      const off = sdk.on({ types: 'request' }, (envelope) => {
        received.push(envelope.request);
      });
      sockets[0]?.emitMessage({
        type: 'request',
        ts: 1,
        request: { action: 'accepted', requestId: 'r-1' },
      });

      expect(received).toEqual([{ action: 'accepted', requestId: 'r-1' }]);
      off();
    });

    /*
    Scenario: Inferring a request envelope from a readonly tuple types filter
    Given a management stream with a fake socket
    When sdk.on is called with a one-element readonly types array
    Then the handler receives the typed request envelope
    */
    it('should infer a request envelope from a readonly tuple types filter', () => {
      const { sockets, wsFactory } = createStreamSocketFactory();
      const sdk = new MockSDK('https://example.com', { wsFactory });
      const received: Array<IRequestEnvelope['request']> = [];

      const off = sdk.on({ types: ['request'] as const }, (envelope) => {
        received.push(envelope.request);
      });
      sockets[0]?.emitMessage({
        type: 'request',
        ts: 1,
        request: { action: 'accepted', requestId: 'r-2' },
      });

      expect(received).toEqual([{ action: 'accepted', requestId: 'r-2' }]);
      off();
    });
  });

  describe('stream lifecycle', () => {
    /*
    Scenario: Closing an active management stream socket
    Given an active management stream subscription
    When sdk.close or sdk.dispose is called
    Then the active socket is closed
    */
    it.each([
      'close',
      'dispose',
    ] as const)('should close the active management stream socket on %s', (method) => {
      const { sockets, wsFactory } = createStreamSocketFactory();
      const sdk = new MockSDK('https://example.com', { wsFactory });

      sdk.onType('request', () => {});
      expect(sockets[0]?.closed).toBe(false);

      sdk[method]();

      expect(sockets[0]?.closed).toBe(true);
    });

    /*
    Scenario: Calling stream teardown repeatedly
    Given a management stream subscription
    When close and dispose are called multiple times
    Then all calls are safe and the socket remains closed
    */
    it('should tolerate repeated close and dispose calls', () => {
      const { sockets, wsFactory } = createStreamSocketFactory();
      const sdk = new MockSDK('https://example.com', { wsFactory });
      sdk.onType('request', () => {});

      expect(() => {
        sdk.close();
        sdk.close();
        sdk.dispose();
        sdk.dispose();
      }).not.toThrow();
      expect(sockets[0]?.closed).toBe(true);
    });

    /*
    Scenario: Subscribing again after close
    Given a management stream that was closed
    When a new subscription is made
    Then a fresh socket opens and delivers envelopes
    */
    it('should allow subscribing again after close', () => {
      const { sockets, wsFactory } = createStreamSocketFactory();
      const sdk = new MockSDK('https://example.com', { wsFactory });
      const offFirst = sdk.onType('request', () => {});
      sdk.close();
      const received: Array<IRequestEnvelope['request']> = [];

      const offSecond = sdk.onType('request', (envelope) => {
        received.push(envelope.request);
      });
      sockets[1]?.emitMessage({
        type: 'request',
        ts: 1,
        request: { action: 'accepted', requestId: 'r-2' },
      });

      expect(sockets).toHaveLength(2);
      expect(received).toEqual([{ action: 'accepted', requestId: 'r-2' }]);
      offSecond();
      offFirst();
    });
  });

  describe('stream diagnostics and inherited hooks', () => {
    /*
    Scenario: Reporting malformed frames through sdk.onStreamDebug
    Given an SDK configured with onStreamDebug and a fake socket
    When a malformed raw frame arrives
    Then onStreamDebug receives an inbound-frame-ignored diagnostic
    */
    it('should invoke onStreamDebug for malformed frames through the sdk', () => {
      const { sockets, wsFactory } = createStreamSocketFactory();
      const onStreamDebug = vi.fn();
      const sdk = new MockSDK('https://example.com', { wsFactory, onStreamDebug });

      const off = sdk.onType('request', () => {});
      sockets[0]?.emitRaw('{not-json');

      expect(onStreamDebug).toHaveBeenCalledWith(
        expect.objectContaining({
          event: 'inbound-frame-ignored',
          reason: 'invalid-json',
        })
      );
      off();
    });

    /*
    Scenario: Inheriting onStreamDebug on a scope
    Given a parent SDK configured with onStreamDebug
    When a scope opens its own stream and receives a malformed frame
    Then the inherited debug hook is invoked
    */
    it('should inherit onStreamDebug on scopes', () => {
      const { sockets, wsFactory } = createStreamSocketFactory();
      const onStreamDebug = vi.fn();
      const sdk = new MockSDK('https://example.com', { wsFactory, onStreamDebug });
      const scope = sdk.createScope();

      const off = scope.onType('request', () => {});
      sockets[0]?.emitRaw('{not-json');

      expect(onStreamDebug).toHaveBeenCalledWith(
        expect.objectContaining({ event: 'inbound-frame-ignored', reason: 'invalid-json' })
      );
      off();
    });

    /*
    Scenario: Disabling inherited onStreamDebug on a scope
    Given a parent SDK configured with onStreamDebug
    When a scope explicitly passes onStreamDebug undefined and receives a malformed frame
    Then the parent debug hook is not invoked
    */
    it('should disable inherited onStreamDebug with explicit undefined', () => {
      const { sockets, wsFactory } = createStreamSocketFactory();
      const onStreamDebug = vi.fn();
      const sdk = new MockSDK('https://example.com', { wsFactory, onStreamDebug });
      const scope = sdk.createScope({ onStreamDebug: undefined });

      const off = scope.onType('request', () => {});
      sockets[0]?.emitRaw('{not-json');

      expect(onStreamDebug).not.toHaveBeenCalled();
      off();
    });

    /*
    Scenario: Inheriting onStreamError on a scope
    Given a parent SDK configured with onStreamError
    When a scope handler throws while processing a frame
    Then the inherited error hook receives the handler error
    */
    it('should inherit onStreamError on scopes', () => {
      const { sockets, wsFactory } = createStreamSocketFactory();
      const onStreamError = vi.fn();
      const sdk = new MockSDK('https://example.com', { wsFactory, onStreamError });
      const scope = sdk.createScope();

      const off = scope.onType('request', () => {
        throw new Error('handler boom');
      });
      sockets[0]?.emitMessage({ type: 'request', ts: 1, request: { action: 'accepted' } });

      expect(onStreamError).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'handler boom' })
      );
      off();
    });

    /*
    Scenario: Disabling inherited onStreamError on a scope
    Given a parent SDK configured with onStreamError
    When a scope explicitly passes onStreamError undefined and a handler throws
    Then the parent error hook is not invoked
    */
    it('should disable inherited onStreamError with explicit undefined', () => {
      const { sockets, wsFactory } = createStreamSocketFactory();
      const onStreamError = vi.fn();
      const sdk = new MockSDK('https://example.com', { wsFactory, onStreamError });
      const scope = sdk.createScope({ onStreamError: undefined });

      const off = scope.onType('request', () => {
        throw new Error('handler boom');
      });
      sockets[0]?.emitMessage({ type: 'request', ts: 1, request: { action: 'accepted' } });

      expect(onStreamError).not.toHaveBeenCalled();
      off();
    });
  });
});
