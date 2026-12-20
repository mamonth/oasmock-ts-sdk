/*
Scenario: HTTP client maps SDK operations to the OASMock control API
Given an injectable fetch returning JSON responses
When the HTTP client methods are called
Then requests target the expected HTTP endpoints and responses and errors are mapped
*/

import { describe, expect, it } from 'vitest';
import { OASMockApiError } from '../errors';
import { captureRejection } from '../test-support/errors';
import { createHttpClient } from './http';

interface IRecordedRequest {
  method: string;
  url: string;
  body?: unknown;
  signal: AbortSignal;
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function recordingFetch(
  handler: (request: Request) => Response | Promise<Response> = () =>
    jsonResponse({ success: true })
): { fetchImpl: typeof fetch; requests: IRecordedRequest[] } {
  const requests: IRecordedRequest[] = [];
  const fetchImpl = (async (input: RequestInfo | URL) => {
    const request = input instanceof Request ? input : new Request(input);
    const bodyText = await request.clone().text();
    requests.push({
      method: request.method,
      url: request.url,
      ...(bodyText.length > 0 ? { body: JSON.parse(bodyText) } : {}),
      signal: request.signal,
    });
    return handler(request);
  }) as unknown as typeof fetch;

  return { fetchImpl, requests };
}

const BASE_URL = 'http://localhost:19191/_mock';

describe('HTTP Client', () => {
  describe('createHttpClient', () => {
    /*
    Scenario: Creating HTTP client with normalized base URL
    Given a base URL with a trailing slash and an injected fetch
    When a client method is called
    Then the request targets the normalized /_mock URL through the injected fetch
    */
    it('should normalize the base URL and use the injected fetch', async () => {
      const { fetchImpl, requests } = recordingFetch(() =>
        jsonResponse({ data: { '': { a: 1 } } })
      );
      const client = createHttpClient('http://localhost:19191/', { fetch: fetchImpl });

      const result = await client.listState();

      expect(requests).toHaveLength(1);
      expect(requests[0]?.method).toBe('GET');
      expect(requests[0]?.url).toBe(`${BASE_URL}/state`);
      expect(result).toEqual({ data: { '': { a: 1 } } });
    });

    /*
    Scenario: HTTP client createExample method
    Given an HTTP client and example data
    When createExample is called
    Then it posts the body to the examples endpoint and returns the response data
    */
    it('should create an example', async () => {
      const payload = { success: true, id: 'test-id' };
      const { fetchImpl, requests } = recordingFetch(() => jsonResponse(payload));
      const client = createHttpClient('http://localhost:19191', { fetch: fetchImpl });
      const exampleData = { path: '/test', response: { code: 200 } };

      const result = await client.createExample(exampleData);

      expect(requests[0]).toMatchObject({
        method: 'POST',
        url: `${BASE_URL}/examples`,
        body: exampleData,
      });
      expect(result).toEqual(payload);
    });

    /*
    Scenario: HTTP client getRequests method without params
    Given an HTTP client and a successful history response
    When getRequests is called without parameters
    Then it requests the requests endpoint without a query and returns the response data
    */
    it('should get requests without parameters', async () => {
      const { fetchImpl, requests } = recordingFetch(() => jsonResponse({ data: [] }));
      const client = createHttpClient('http://localhost:19191', { fetch: fetchImpl });

      const result = await client.getRequests();

      expect(requests[0]).toMatchObject({
        method: 'GET',
        url: `${BASE_URL}/requests`,
      });
      expect(result).toEqual({ data: [] });
    });

    /*
    Scenario: HTTP client getRequests method with params
    Given an HTTP client and query parameters
    When getRequests is called with parameters
    Then it serializes the query onto the requests endpoint
    */
    it('should get requests with parameters', async () => {
      const { fetchImpl, requests } = recordingFetch(() => jsonResponse({ data: [] }));
      const client = createHttpClient('http://localhost:19191', { fetch: fetchImpl });

      const result = await client.getRequests({ path: '/test', limit: 10 });

      expect(requests[0]?.url).toBe(`${BASE_URL}/requests?path=%2Ftest&limit=10`);
      expect(result).toEqual({ data: [] });
    });

    /*
    Scenario: HTTP client deleteExample method
    Given an HTTP client and an example id
    When deleteExample is called
    Then it deletes the example endpoint and exposes the success status
    */
    it('should delete an example', async () => {
      const { fetchImpl, requests } = recordingFetch(() => jsonResponse({ success: true }));
      const client = createHttpClient('http://localhost:19191', { fetch: fetchImpl });

      const result = await client.deleteExample('example-1');

      expect(requests[0]).toMatchObject({
        method: 'DELETE',
        url: `${BASE_URL}/examples/example-1`,
      });
      expect(result).toEqual({ status: 200, error: undefined });
    });

    /*
    Scenario: HTTP client deleteExample exposes a 404 status
    Given the server returns a missing example error
    When deleteExample is called
    Then the status and error payload are preserved for idempotent cleanup
    */
    it('should expose the delete status and error', async () => {
      const { fetchImpl } = recordingFetch(() => jsonResponse({ error: 'not found' }, 404));
      const client = createHttpClient('http://localhost:19191', { fetch: fetchImpl });

      const result = await client.deleteExample('missing');

      expect(result).toEqual({ status: 404, error: { error: 'not found' } });
    });

    /*
    Scenario: HTTP client deleteExample forwards an AbortSignal
    Given an aborted AbortSignal
    When deleteExample is called
    Then the signal is attached to the HTTP request
    */
    it('should forward an AbortSignal', async () => {
      const controller = new AbortController();
      controller.abort();
      const { fetchImpl, requests } = recordingFetch(() => jsonResponse({ success: true }));
      const client = createHttpClient('http://localhost:19191', { fetch: fetchImpl });

      await client.deleteExample('example-1', controller.signal);

      expect(requests[0]?.signal.aborted).toBe(true);
    });

    /*
    Scenario: HTTP client fireEvent method
    Given an HTTP client and an event body
    When fireEvent is called
    Then it posts the event body to the events endpoint
    */
    it('should fire an event', async () => {
      const { fetchImpl, requests } = recordingFetch(() => jsonResponse({ success: true }));
      const client = createHttpClient('http://localhost:19191', { fetch: fetchImpl });
      const body = { name: 'user.created', global: true };

      const result = await client.fireEvent(body);

      expect(requests[0]).toMatchObject({
        method: 'POST',
        url: `${BASE_URL}/events`,
        body,
      });
      expect(result).toEqual({ success: true });
    });

    /*
    Scenario: HTTP client postMessage method
    Given an HTTP client and a message body
    When postMessage is called
    Then it posts the message body to the async messages endpoint
    */
    it('should post a message to a channel', async () => {
      const { fetchImpl, requests } = recordingFetch(() => jsonResponse({ success: true }));
      const client = createHttpClient('http://localhost:19191', { fetch: fetchImpl });
      const body = { channel: '/schema/user/updates', payload: { kind: 'ping' } };

      const result = await client.postMessage(body);

      expect(requests[0]).toMatchObject({
        method: 'POST',
        url: `${BASE_URL}/async/messages`,
        body,
      });
      expect(result).toEqual({ success: true });
    });

    /*
    Scenario: HTTP client listConsumers method with channel
    Given an HTTP client and a channel
    When listConsumers is called
    Then it serializes the channel query onto the consumers endpoint
    */
    it('should list consumers for a channel', async () => {
      const { fetchImpl, requests } = recordingFetch(() => jsonResponse({ consumers: [] }));
      const client = createHttpClient('http://localhost:19191', { fetch: fetchImpl });

      const result = await client.listConsumers('/schema/user/updates');

      expect(requests[0]?.url).toBe(
        `${BASE_URL}/async/consumers?channel=%2Fschema%2Fuser%2Fupdates`
      );
      expect(result).toEqual({ consumers: [] });
    });

    /*
    Scenario: HTTP client listConsumers method without channel
    Given an HTTP client
    When listConsumers is called without a channel
    Then it requests all consumers without a query
    */
    it('should list consumers across all channels', async () => {
      const { fetchImpl, requests } = recordingFetch(() => jsonResponse({ consumers: [] }));
      const client = createHttpClient('http://localhost:19191', { fetch: fetchImpl });

      await client.listConsumers();

      expect(requests[0]).toMatchObject({
        method: 'GET',
        url: `${BASE_URL}/async/consumers`,
      });
    });

    /*
    Scenario: HTTP client disconnectConsumer method
    Given an HTTP client, connection id, and close query
    When disconnectConsumer is called
    Then it deletes the consumer endpoint with the serialized query
    */
    it('should disconnect a consumer with query', async () => {
      const { fetchImpl, requests } = recordingFetch(() => jsonResponse({ success: true }));
      const client = createHttpClient('http://localhost:19191', { fetch: fetchImpl });

      const result = await client.disconnectConsumer('conn-1', { abrupt: true });

      expect(requests[0]).toMatchObject({
        method: 'DELETE',
        url: `${BASE_URL}/async/consumers/conn-1?abrupt=true`,
      });
      expect(result).toEqual({ success: true });
    });

    /*
    Scenario: HTTP client disconnectConsumer method without query
    Given an HTTP client and connection id
    When disconnectConsumer is called without query
    Then it deletes the consumer endpoint without a query
    */
    it('should disconnect a consumer without query', async () => {
      const { fetchImpl, requests } = recordingFetch(() => jsonResponse({ success: true }));
      const client = createHttpClient('http://localhost:19191', { fetch: fetchImpl });

      await client.disconnectConsumer('conn-1');

      expect(requests[0]).toMatchObject({
        method: 'DELETE',
        url: `${BASE_URL}/async/consumers/conn-1`,
      });
    });
  });

  describe('state and error handling', () => {
    const namespaceCases: Array<[string, string, string]> = [
      ['a leading-slash schema prefix', '/v1', '/state//v1'],
      ['a multi-segment namespace', 'api/v2', '/state/api/v2'],
      ['a namespace with special characters', 'api/a b/c?d#e%', '/state/api/a%20b/c%3Fd%23e%25'],
      ['a single-segment namespace', 'v1', '/state/v1'],
    ];

    /*
    Scenario: Listing all state namespaces
    Given an HTTP client and a successful state snapshot response
    When listState is called
    Then it gets the state endpoint and returns the snapshot data
    */
    it('should list all state namespaces', async () => {
      const { fetchImpl, requests } = recordingFetch(() =>
        jsonResponse({ data: { '': { a: 1 } } })
      );
      const client = createHttpClient('http://localhost:19191', { fetch: fetchImpl });

      const result = await client.listState();

      expect(requests[0]).toMatchObject({
        method: 'GET',
        url: `${BASE_URL}/state`,
      });
      expect(result).toEqual({ data: { '': { a: 1 } } });
    });

    /*
    Scenario: Reading state from namespaces with distinct raw prefixes
    Given raw schema-prefix namespaces
    When getStateNamespace is called
    Then it requests the slash-preserving state path for each namespace
    */
    it.each(namespaceCases)('should get state for %s', async (_label, namespace, path) => {
      const { fetchImpl, requests } = recordingFetch(() => jsonResponse({ data: { a: 1 } }));
      const client = createHttpClient('http://localhost:19191', { fetch: fetchImpl });

      const result = await client.getStateNamespace(namespace);

      expect(requests[0]).toMatchObject({
        method: 'GET',
        url: `${BASE_URL}${path}`,
      });
      expect(result).toEqual({ data: { a: 1 } });
    });

    /*
    Scenario: Reading state from the empty namespace
    Given the empty namespace
    When getStateNamespace is called
    Then it requests the state endpoint with an empty namespace path
    */
    it('should get state from the empty namespace', async () => {
      const { fetchImpl, requests } = recordingFetch(() => jsonResponse({ data: {} }));
      const client = createHttpClient('http://localhost:19191', { fetch: fetchImpl });

      const result = await client.getStateNamespace('');

      expect(requests[0]).toMatchObject({
        method: 'GET',
        url: `${BASE_URL}/state/`,
      });
      expect(result).toEqual({ data: {} });
    });

    /*
    Scenario: Setting state in namespaces with distinct raw prefixes
    Given non-empty raw schema-prefix namespaces and values
    When setStateValues is called
    Then it posts the values body to the slash-preserving state path
    */
    it.each(namespaceCases)('should set state for %s', async (_label, namespace, path) => {
      const { fetchImpl, requests } = recordingFetch(() => jsonResponse({ success: true }));
      const client = createHttpClient('http://localhost:19191', { fetch: fetchImpl });

      const result = await client.setStateValues(namespace, { a: 1 });

      expect(requests[0]).toMatchObject({
        method: 'POST',
        url: `${BASE_URL}${path}`,
        body: { values: { a: 1 } },
      });
      expect(result).toEqual({ success: true });
    });

    /*
    Scenario: Setting state in the empty namespace
    Given the empty namespace and values
    When setStateValues is called
    Then it posts to the empty-namespace state endpoint
    */
    it('should set state in the empty namespace', async () => {
      const { fetchImpl, requests } = recordingFetch(() => jsonResponse({ success: true }));
      const client = createHttpClient('http://localhost:19191', { fetch: fetchImpl });

      const result = await client.setStateValues('', { a: 1 });

      expect(requests[0]).toMatchObject({
        method: 'POST',
        url: `${BASE_URL}/state`,
        body: { values: { a: 1 } },
      });
      expect(result).toEqual({ success: true });
    });

    /*
    Scenario: Clearing state namespaces with distinct raw prefixes
    Given namespaces including the empty namespace
    When clearStateNamespace is called
    Then it deletes the slash-preserving state path for each namespace
    */
    it.each<[string, string, string]>([
      ...namespaceCases,
      ['the empty namespace', '', '/state/'],
    ])('should clear state for %s', async (_label, namespace, path) => {
      const { fetchImpl, requests } = recordingFetch(() => jsonResponse({ success: true }));
      const client = createHttpClient('http://localhost:19191', { fetch: fetchImpl });

      const result = await client.clearStateNamespace(namespace);

      expect(requests[0]).toMatchObject({
        method: 'DELETE',
        url: `${BASE_URL}${path}`,
      });
      expect(result).toEqual({ success: true });
    });

    /*
    Scenario: Clearing all state
    Given an HTTP client
    When clearAllState is called
    Then it deletes the state endpoint and returns the action response
    */
    it('should clear all state', async () => {
      const { fetchImpl, requests } = recordingFetch(() => jsonResponse({ success: true }));
      const client = createHttpClient('http://localhost:19191', { fetch: fetchImpl });

      const result = await client.clearAllState();

      expect(requests[0]).toMatchObject({
        method: 'DELETE',
        url: `${BASE_URL}/state`,
      });
      expect(result).toEqual({ success: true });
    });

    /*
    Scenario: Propagating state request errors
    Given the server returns a state error payload
    When getStateNamespace is called
    Then it rejects with an OASMockApiError carrying the server message, status, and details
    */
    it('should throw an OASMockApiError for state errors', async () => {
      const error = { error: 'namespace state unavailable' };
      const { fetchImpl } = recordingFetch(() => jsonResponse(error, 500));
      const client = createHttpClient('http://localhost:19191', { fetch: fetchImpl });

      const failure = await captureRejection(() => client.getStateNamespace('v1'));

      expect(failure).toBeInstanceOf(OASMockApiError);
      expect(failure).toMatchObject({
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
    Then it rejects with an OASMockApiError carrying the server message and status
    */
    it('should throw an OASMockApiError with the server message', async () => {
      const error = { error: 'conditions cannot mix event and reply contexts' };
      const { fetchImpl } = recordingFetch(() => jsonResponse(error, 400));
      const client = createHttpClient('http://localhost:19191', { fetch: fetchImpl });

      const failure = await captureRejection(() =>
        client.createExample({ path: '/x', response: { code: 200 } })
      );

      expect(failure).toBeInstanceOf(OASMockApiError);
      expect(failure).toMatchObject({
        message: 'conditions cannot mix event and reply contexts',
        status: 400,
        details: error,
      });
    });

    /*
    Scenario: Preserving a transport error message on API failures
    Given the transport rejects with an Error
    When getStateNamespace is called
    Then it rejects with an OASMockApiError preserving the underlying reason and cause
    */
    it('should preserve the underlying transport error message', async () => {
      const transportError = new Error('network unreachable');
      const { fetchImpl } = recordingFetch(() => {
        throw transportError;
      });
      const client = createHttpClient('http://localhost:19191', { fetch: fetchImpl });

      const failure = await captureRejection(() => client.getStateNamespace('v1'));

      expect(failure).toBeInstanceOf(OASMockApiError);
      expect(failure).toMatchObject({
        name: 'OASMockApiError',
        message: 'network unreachable',
        status: undefined,
      });
      expect((failure as OASMockApiError).details).toBe(transportError);
      expect((failure as OASMockApiError).cause).toBe(transportError);
    });

    /*
    Scenario: Normalizing malformed transport results
    Given the transport resolves with a non-Response value
    When createExample is called
    Then it rejects with OASMockApiError instead of leaking a raw TypeError
    */
    it('should reject malformed transport results with OASMockApiError', async () => {
      const { fetchImpl } = recordingFetch(() => undefined as unknown as Response);
      const client = createHttpClient('http://localhost:19191', { fetch: fetchImpl });

      const failure = await captureRejection(() =>
        client.createExample({ path: '/x', response: { code: 200 } })
      );

      expect(failure).toBeInstanceOf(OASMockApiError);
      expect((failure as OASMockApiError).cause).toBeInstanceOf(TypeError);
    });
  });
});
