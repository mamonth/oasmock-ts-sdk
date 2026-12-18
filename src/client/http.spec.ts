/*
Scenario: HTTP client wraps the generated OASMock control API
Given the generated SDK and client factories
When the HTTP client methods are called
Then the corresponding generated calls are made with the expected arguments
*/

import { describe, expect, it, vi } from 'vitest';
import { createHttpClient } from './http';

const {
  mockCreateExample,
  mockDeleteExample,
  mockGetRequests,
  mockFireEvent,
  mockPostMessage,
  mockListConsumers,
  mockDisconnectConsumer,
  mockCreateClient,
  mockCreateConfig,
} = vi.hoisted(() => ({
  mockCreateExample: vi.fn(),
  mockDeleteExample: vi.fn(),
  mockGetRequests: vi.fn(),
  mockFireEvent: vi.fn(),
  mockPostMessage: vi.fn(),
  mockListConsumers: vi.fn(),
  mockDisconnectConsumer: vi.fn(),
  mockCreateClient: vi.fn(),
  mockCreateConfig: vi.fn(),
}));

vi.mock('./generated', () => ({
  createExample: mockCreateExample,
  deleteExample: mockDeleteExample,
  getRequests: mockGetRequests,
  fireEvent: mockFireEvent,
  postMessage: mockPostMessage,
  listConsumers: mockListConsumers,
  disconnectConsumer: mockDisconnectConsumer,
}));

vi.mock('./generated/client', () => ({
  createClient: mockCreateClient,
  createConfig: mockCreateConfig,
}));

describe('HTTP Client', () => {
  const mockClientInstance = {
    get: vi.fn(),
    post: vi.fn(),
    delete: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateConfig.mockReturnValue({ baseUrl: 'http://localhost:19191/_mock' });
    mockCreateClient.mockReturnValue(mockClientInstance);
  });

  describe('createHttpClient', () => {
    /*
    Scenario: Creating HTTP client with normalized base URL
    Given a base URL
    When createHttpClient is called
    Then creates client with normalized base URL
    */
    it('should create client with normalized base URL', () => {
      createHttpClient('http://localhost:19191');
      expect(mockCreateConfig).toHaveBeenCalledWith({
        baseUrl: 'http://localhost:19191/_mock',
      });
      expect(mockCreateClient).toHaveBeenCalledWith({ baseUrl: 'http://localhost:19191/_mock' });
    });

    /*
    Scenario: HTTP client createExample method
    Given HTTP client and example data
    When createExample is called
    Then calls generated createExample with client and body
    */
    it('should create example via generated SDK', async () => {
      const mockResponse = { data: { success: true, id: 'test-id' } };
      mockCreateExample.mockResolvedValue(mockResponse);
      const client = createHttpClient('http://localhost:19191');

      const exampleData = { path: '/test', response: { code: 200 } };
      const result = await client.createExample(exampleData);

      expect(mockCreateExample).toHaveBeenCalledWith({
        client: mockClientInstance,
        body: exampleData,
      });
      expect(result).toEqual(mockResponse.data);
    });

    /*
    Scenario: HTTP client getRequests method without params
    Given HTTP client
    When getRequests is called without parameters
    Then calls generated getRequests with client only
    */
    it('should get requests without parameters', async () => {
      const mockResponse = { data: { data: [] } };
      mockGetRequests.mockResolvedValue(mockResponse);
      const client = createHttpClient('http://localhost:19191');

      const result = await client.getRequests();

      expect(mockGetRequests).toHaveBeenCalledWith({ client: mockClientInstance });
      expect(result).toEqual(mockResponse.data);
    });

    /*
    Scenario: HTTP client getRequests method with params
    Given HTTP client and query parameters
    When getRequests is called with parameters
    Then calls generated getRequests with client and query
    */
    it('should get requests with parameters', async () => {
      const mockResponse = { data: { data: [] } };
      mockGetRequests.mockResolvedValue(mockResponse);
      const client = createHttpClient('http://localhost:19191');

      const params = { path: '/test', limit: 10 };
      const result = await client.getRequests(params);

      expect(mockGetRequests).toHaveBeenCalledWith({
        client: mockClientInstance,
        query: params,
      });
      expect(result).toEqual(mockResponse.data);
    });

    /*
    Scenario: HTTP client deleteExample method
    Given HTTP client and an example id
    When deleteExample is called
    Then calls generated deleteExample with client and path
    */
    it('should delete an example', async () => {
      const mockResponse = {
        data: { success: true },
        error: undefined,
        response: { status: 200 },
      };
      mockDeleteExample.mockResolvedValue(mockResponse);
      const client = createHttpClient('http://localhost:19191');

      const result = await client.deleteExample('example-1');

      expect(mockDeleteExample).toHaveBeenCalledWith({
        client: mockClientInstance,
        path: { exampleId: 'example-1' },
      });
      expect(result).toEqual({ status: 200, error: undefined });
    });

    /*
    Scenario: HTTP client deleteExample exposes a 404 status
    Given the generated client returns a missing example error
    When deleteExample is called
    Then the status is preserved for idempotent cleanup
    */
    it('should expose the delete status and error', async () => {
      mockDeleteExample.mockResolvedValue({
        data: undefined,
        error: { error: 'not found' },
        request: {},
        response: { status: 404 },
      });
      const client = createHttpClient('http://localhost:19191');

      const result = await client.deleteExample('missing');

      expect(result).toEqual({ status: 404, error: { error: 'not found' } });
    });

    /*
    Scenario: HTTP client deleteExample forwards an AbortSignal
    Given an AbortSignal
    When deleteExample is called
    Then the signal is passed to the generated client
    */
    it('should forward an AbortSignal', async () => {
      const controller = new AbortController();
      mockDeleteExample.mockResolvedValue({
        data: { success: true },
        error: undefined,
        response: { status: 200 },
      });
      const client = createHttpClient('http://localhost:19191');

      await client.deleteExample('example-1', controller.signal);

      expect(mockDeleteExample).toHaveBeenCalledWith({
        client: mockClientInstance,
        path: { exampleId: 'example-1' },
        signal: controller.signal,
      });
    });

    /*
    Scenario: HTTP client fireEvent method
    Given HTTP client and an event body
    When fireEvent is called
    Then calls generated fireEvent with client and body
    */
    it('should fire an event', async () => {
      const mockResponse = { data: { success: true } };
      mockFireEvent.mockResolvedValue(mockResponse);
      const client = createHttpClient('http://localhost:19191');

      const body = { name: 'user.created', global: true };
      const result = await client.fireEvent(body);

      expect(mockFireEvent).toHaveBeenCalledWith({ client: mockClientInstance, body });
      expect(result).toEqual(mockResponse.data);
    });

    /*
    Scenario: HTTP client postMessage method
    Given HTTP client and a message body
    When postMessage is called
    Then calls generated postMessage with client and body
    */
    it('should post a message to a channel', async () => {
      const mockResponse = { data: { success: true } };
      mockPostMessage.mockResolvedValue(mockResponse);
      const client = createHttpClient('http://localhost:19191');

      const body = { channel: '/schema/user/updates', payload: { kind: 'ping' } };
      const result = await client.postMessage(body);

      expect(mockPostMessage).toHaveBeenCalledWith({ client: mockClientInstance, body });
      expect(result).toEqual(mockResponse.data);
    });

    /*
    Scenario: HTTP client listConsumers method with channel
    Given HTTP client and a channel
    When listConsumers is called
    Then calls generated listConsumers with client and query
    */
    it('should list consumers for a channel', async () => {
      const mockResponse = { data: { consumers: [] } };
      mockListConsumers.mockResolvedValue(mockResponse);
      const client = createHttpClient('http://localhost:19191');

      const result = await client.listConsumers('/schema/user/updates');

      expect(mockListConsumers).toHaveBeenCalledWith({
        client: mockClientInstance,
        query: { channel: '/schema/user/updates' },
      });
      expect(result).toEqual(mockResponse.data);
    });

    /*
    Scenario: HTTP client listConsumers method without channel
    Given HTTP client
    When listConsumers is called without a channel
    Then calls generated listConsumers with client only
    */
    it('should list consumers across all channels', async () => {
      const mockResponse = { data: { consumers: [] } };
      mockListConsumers.mockResolvedValue(mockResponse);
      const client = createHttpClient('http://localhost:19191');

      await client.listConsumers();

      expect(mockListConsumers).toHaveBeenCalledWith({ client: mockClientInstance });
    });

    /*
    Scenario: HTTP client disconnectConsumer method
    Given HTTP client, connection id, and close query
    When disconnectConsumer is called
    Then calls generated disconnectConsumer with client, path, and query
    */
    it('should disconnect a consumer with query', async () => {
      const mockResponse = { data: { success: true } };
      mockDisconnectConsumer.mockResolvedValue(mockResponse);
      const client = createHttpClient('http://localhost:19191');

      const result = await client.disconnectConsumer('conn-1', { abrupt: true });

      expect(mockDisconnectConsumer).toHaveBeenCalledWith({
        client: mockClientInstance,
        path: { connectionId: 'conn-1' },
        query: { abrupt: true },
      });
      expect(result).toEqual(mockResponse.data);
    });

    /*
    Scenario: HTTP client disconnectConsumer method without query
    Given HTTP client and connection id
    When disconnectConsumer is called without query
    Then calls generated disconnectConsumer without a query
    */
    it('should disconnect a consumer without query', async () => {
      const mockResponse = { data: { success: true } };
      mockDisconnectConsumer.mockResolvedValue(mockResponse);
      const client = createHttpClient('http://localhost:19191');

      await client.disconnectConsumer('conn-1');

      expect(mockDisconnectConsumer).toHaveBeenCalledWith({
        client: mockClientInstance,
        path: { connectionId: 'conn-1' },
      });
    });
  });

  describe('state and error handling', () => {
    const nonEmptyNamespaceUrlCases: Array<[string, string, string]> = [
      ['a leading-slash schema prefix', '/v1', '/state//v1'],
      ['a multi-segment namespace', 'api/v1', '/state/api/v1'],
      ['a namespace with special characters', 'api/a b/c?d#e%', '/state/api/a%20b/c%3Fd%23e%25'],
    ];

    /*
    Scenario: Listing all state namespaces
    Given an HTTP client and a successful state snapshot response
    When listState is called
    Then GETs the state collection and returns the snapshot data
    */
    it('should list all state namespaces', async () => {
      mockClientInstance.get.mockResolvedValue({ data: { data: { '': { a: 1 } } } });
      const client = createHttpClient('http://localhost:19191');

      const result = await client.listState();

      expect(mockClientInstance.get).toHaveBeenCalledWith({ url: '/state' });
      expect(result).toEqual({ data: { '': { a: 1 } } });
    });

    /*
    Scenario: Reading state from namespaces with distinct raw prefixes
    Given raw schema-prefix namespaces
    When getStateNamespace is called
    Then GETs the encoded namespace URL preserving separators and the leading slash
    */
    it.each(
      nonEmptyNamespaceUrlCases
    )('should get state for %s', async (_label, namespace, expectedUrl) => {
      mockClientInstance.get.mockResolvedValue({ data: { data: { a: 1 } } });
      const client = createHttpClient('http://localhost:19191');

      const result = await client.getStateNamespace(namespace);

      expect(mockClientInstance.get).toHaveBeenCalledWith({ url: expectedUrl });
      expect(result).toEqual({ data: { a: 1 } });
    });

    /*
    Scenario: Reading state from the empty namespace
    Given the empty namespace
    When getStateNamespace is called
    Then GETs the trailing-slash empty namespace URL
    */
    it('should get state from the empty namespace', async () => {
      mockClientInstance.get.mockResolvedValue({ data: { data: {} } });
      const client = createHttpClient('http://localhost:19191');

      const result = await client.getStateNamespace('');

      expect(mockClientInstance.get).toHaveBeenCalledWith({ url: '/state/' });
      expect(result).toEqual({ data: {} });
    });

    /*
    Scenario: Setting state in namespaces with distinct raw prefixes
    Given non-empty raw schema-prefix namespaces and values
    When setStateValues is called
    Then POSTs the encoded namespace URL with JSON headers and the values body
    */
    it.each(
      nonEmptyNamespaceUrlCases
    )('should set state for %s', async (_label, namespace, expectedUrl) => {
      mockClientInstance.post.mockResolvedValue({ data: { success: true } });
      const client = createHttpClient('http://localhost:19191');

      const result = await client.setStateValues(namespace, { a: 1 });

      expect(mockClientInstance.post).toHaveBeenCalledWith({
        url: expectedUrl,
        body: { values: { a: 1 } },
        headers: { 'Content-Type': 'application/json' },
      });
      expect(result).toEqual({ success: true });
    });

    /*
    Scenario: Setting state in the empty namespace
    Given the empty namespace and values
    When setStateValues is called
    Then POSTs the /state collection endpoint rather than the trailing-slash URL
    */
    it('should set state in the empty namespace', async () => {
      mockClientInstance.post.mockResolvedValue({ data: { success: true } });
      const client = createHttpClient('http://localhost:19191');

      const result = await client.setStateValues('', { a: 1 });

      expect(mockClientInstance.post).toHaveBeenCalledWith({
        url: '/state',
        body: { values: { a: 1 } },
        headers: { 'Content-Type': 'application/json' },
      });
      expect(result).toEqual({ success: true });
    });

    /*
    Scenario: Clearing state namespaces with distinct raw prefixes
    Given namespaces including the empty namespace
    When clearStateNamespace is called
    Then DELETEs the encoded namespace URL, using the trailing slash for the empty namespace
    */
    it.each<[string, string, string]>([
      ...nonEmptyNamespaceUrlCases,
      ['the empty namespace', '', '/state/'],
    ])('should clear state for %s', async (_label, namespace, expectedUrl) => {
      mockClientInstance.delete.mockResolvedValue({ data: { success: true } });
      const client = createHttpClient('http://localhost:19191');

      const result = await client.clearStateNamespace(namespace);

      expect(mockClientInstance.delete).toHaveBeenCalledWith({ url: expectedUrl });
      expect(result).toEqual({ success: true });
    });

    /*
    Scenario: Clearing all state
    Given an HTTP client
    When clearAllState is called
    Then DELETEs the /state collection and returns the action response
    */
    it('should clear all state', async () => {
      mockClientInstance.delete.mockResolvedValue({ data: { success: true } });
      const client = createHttpClient('http://localhost:19191');

      const result = await client.clearAllState();

      expect(mockClientInstance.delete).toHaveBeenCalledWith({ url: '/state' });
      expect(result).toEqual({ success: true });
    });

    /*
    Scenario: Propagating state request errors
    Given the generated client returns a state error payload
    When getStateNamespace is called
    Then rejects with an OASMockApiError carrying the server message, status, and details
    */
    it('should throw an OASMockApiError for state errors', async () => {
      const error = { error: 'namespace state unavailable' };
      mockClientInstance.get.mockResolvedValue({
        data: undefined,
        error,
        response: { status: 500 },
      });
      const client = createHttpClient('http://localhost:19191');

      await expect(client.getStateNamespace('v1')).rejects.toMatchObject({
        name: 'OASMockApiError',
        message: 'namespace state unavailable',
        status: 500,
        details: error,
      });
    });

    /*
    Scenario: Propagating server validation errors
    Given the server returns a 400 error payload
    When createExample is called
    Then rejects with an OASMockApiError carrying the server message and status
    */
    it('should throw an OASMockApiError with the server message', async () => {
      mockCreateExample.mockResolvedValue({
        data: undefined,
        error: { error: 'conditions cannot mix event and reply contexts' },
        response: { status: 400 },
      });
      const client = createHttpClient('http://localhost:19191');

      await expect(client.createExample({ path: '/x', response: { code: 200 } })).rejects.toThrow(
        'conditions cannot mix event and reply contexts'
      );
    });
  });
});
