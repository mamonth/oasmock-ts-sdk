import { extractErrorReason, OASMockApiError } from '../errors';
import { normalizeBaseUrl, stateNamespacePath } from '../internal/url';
import {
  clearAllState as clearAllStateCall,
  clearStateNamespace as clearStateNamespaceCall,
  createExample,
  deleteExample as deleteExampleCall,
  disconnectConsumer as disconnectConsumerCall,
  fireEvent as fireEventCall,
  getRequests,
  getStateNamespace as getStateNamespaceCall,
  listConsumers,
  listState as listStateCall,
  type Options,
  postMessage,
  setEmptyNamespaceState as setEmptyNamespaceStateCall,
  setStateValue as setStateValueCall,
} from './generated';
import { createClient, createConfig } from './generated/client';
import type {
  AddExampleRequest,
  DisconnectConsumerData,
  FireEventRequest,
  GetRequestsData,
  ListConsumersData,
  MessagesRequest,
  StateWriteRequest,
} from './generated/types.gen';

export { OASMockApiError } from '../errors';

interface ApiResult {
  error?: unknown;
  response?: { status?: number };
}

function throwApiError(result: ApiResult, fallback: string): never {
  throw new OASMockApiError(
    extractErrorReason(result.error) ?? fallback,
    result.response?.status,
    result.error,
    result.error
  );
}

function assertNoError(result: ApiResult, fallback: string): void {
  if (result.error !== undefined) {
    throwApiError(result, fallback);
  }
}

/**
 * Optional dependencies for the generated HTTP client.
 */
export interface IHttpClientOptions {
  fetch?: typeof fetch;
}

/**
 * Creates an HTTP client wrapping the generated OASMock control API.
 */
export function createHttpClient(baseUrl: string, options?: IHttpClientOptions) {
  const baseConfig = { baseUrl: normalizeBaseUrl(baseUrl) };
  const client = createClient(
    createConfig(
      options?.fetch !== undefined ? { ...baseConfig, fetch: options.fetch } : baseConfig
    )
  );

  function stateNamespaceOptions(namespace: string) {
    const options = { client, path: { namespace } };
    return namespace.includes('/') ? { ...options, url: stateNamespacePath(namespace) } : options;
  }

  return {
    async createExample(data: AddExampleRequest) {
      const result = await createExample({
        client,
        body: data,
      });
      assertNoError(result, 'Failed to create example');
      return result.data;
    },
    async deleteExample(exampleId: string, signal?: AbortSignal) {
      const result = await deleteExampleCall({
        client,
        path: { exampleId },
        ...(signal !== undefined ? { signal } : {}),
      });
      return { status: result.response?.status, error: result.error };
    },
    async getRequests(params?: GetRequestsData['query']) {
      const options: Options<GetRequestsData> = { client };
      if (params !== undefined) {
        options.query = params;
      }
      const result = await getRequests(options);
      assertNoError(result, 'Failed to retrieve request history');
      return result.data;
    },
    async listState() {
      const result = await listStateCall({ client });
      assertNoError(result, 'Failed to list state');
      return result.data;
    },
    async getStateNamespace(namespace: string) {
      const result = await getStateNamespaceCall(stateNamespaceOptions(namespace));
      assertNoError(result, 'Failed to get state');
      return result.data;
    },
    async setStateValues(namespace: string, values: StateWriteRequest['values']) {
      const options = namespace ? { ...stateNamespaceOptions(namespace), body: { values } } : null;
      const result = options
        ? await setStateValueCall(options)
        : await setEmptyNamespaceStateCall({ client, body: { values } });
      assertNoError(result, 'Failed to set state');
      return result.data;
    },
    async clearStateNamespace(namespace: string) {
      const result = await clearStateNamespaceCall(stateNamespaceOptions(namespace));
      assertNoError(result, 'Failed to clear state');
      return result.data;
    },
    async clearAllState() {
      const result = await clearAllStateCall({ client });
      assertNoError(result, 'Failed to clear state');
      return result.data;
    },
    async fireEvent(body: FireEventRequest) {
      const result = await fireEventCall({ client, body });
      assertNoError(result, 'Failed to fire event');
      return result.data;
    },
    async postMessage(body: MessagesRequest) {
      const result = await postMessage({ client, body });
      assertNoError(result, 'Failed to push message');
      return result.data;
    },
    async listConsumers(channel?: string) {
      const options: Options<ListConsumersData> = { client };
      if (channel !== undefined) {
        options.query = { channel };
      }
      const result = await listConsumers(options);
      assertNoError(result, 'Failed to list consumers');
      return result.data;
    },
    async disconnectConsumer(connectionId: string, query?: DisconnectConsumerData['query']) {
      const options: Options<DisconnectConsumerData> = { client, path: { connectionId } };
      if (query !== undefined) {
        options.query = query;
      }
      const result = await disconnectConsumerCall(options);
      assertNoError(result, 'Failed to disconnect consumer');
      return result.data;
    },
  };
}

export type HttpClient = ReturnType<typeof createHttpClient>;
