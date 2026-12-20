import { OASMockApiError } from '../errors';
import {
  assertNoApiError,
  type IApiResult,
  normalizeUnexpectedApiError,
} from '../internal/api-result';
import { isRecord } from '../internal/guards';
import { normalizeBaseUrl, resolveStateNamespaceTarget } from '../internal/url';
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

/**
 * Runs one generated-client call, normalizing unexpected client throws (such
 * as invalid JSON on a 200 response) into OASMockApiError.
 */
async function executeGenerated<T>(
  operation: () => T,
  fallback: string,
  checkError = true
): Promise<Awaited<T>> {
  let result: Awaited<T>;
  try {
    result = await operation();
  } catch (cause) {
    throw normalizeUnexpectedApiError(cause, fallback);
  }
  if (!isRecord(result)) {
    throw new OASMockApiError({ message: fallback, details: result });
  }
  if (checkError) {
    assertNoApiError(result as IApiResult, fallback);
  }
  return result;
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
    return { client, ...resolveStateNamespaceTarget(namespace).options };
  }

  return {
    async createExample(data: AddExampleRequest) {
      const result = await executeGenerated(
        () => createExample({ client, body: data }),
        'Failed to create example'
      );
      return result.data;
    },
    async deleteExample(exampleId: string, signal?: AbortSignal) {
      const result = await executeGenerated(
        () =>
          deleteExampleCall({
            client,
            path: { exampleId },
            ...(signal !== undefined ? { signal } : {}),
          }),
        'Failed to delete example',
        false
      );
      return { status: result.response?.status, error: result.error };
    },
    async getRequests(params?: GetRequestsData['query']) {
      const options: Options<GetRequestsData> = { client };
      if (params !== undefined) {
        options.query = params;
      }
      const result = await executeGenerated(
        () => getRequests(options),
        'Failed to retrieve request history'
      );
      return result.data;
    },
    async listState() {
      const result = await executeGenerated(
        () => listStateCall({ client }),
        'Failed to list state'
      );
      return result.data;
    },
    async getStateNamespace(namespace: string) {
      const result = await executeGenerated(
        () => getStateNamespaceCall(stateNamespaceOptions(namespace)),
        'Failed to get state'
      );
      return result.data;
    },
    async setStateValues(namespace: string, values: StateWriteRequest['values']) {
      const target = resolveStateNamespaceTarget(namespace);
      const result =
        target.namespace === ''
          ? await executeGenerated(
              () => setEmptyNamespaceStateCall({ client, body: { values } }),
              'Failed to set state'
            )
          : await executeGenerated(
              () => setStateValueCall({ client, ...target.options, body: { values } }),
              'Failed to set state'
            );
      return result.data;
    },
    async clearStateNamespace(namespace: string) {
      const result = await executeGenerated(
        () => clearStateNamespaceCall(stateNamespaceOptions(namespace)),
        'Failed to clear state'
      );
      return result.data;
    },
    async clearAllState() {
      const result = await executeGenerated(
        () => clearAllStateCall({ client }),
        'Failed to clear state'
      );
      return result.data;
    },
    async fireEvent(body: FireEventRequest) {
      const result = await executeGenerated(
        () => fireEventCall({ client, body }),
        'Failed to fire event'
      );
      return result.data;
    },
    async postMessage(body: MessagesRequest) {
      const result = await executeGenerated(
        () => postMessage({ client, body }),
        'Failed to push message'
      );
      return result.data;
    },
    async listConsumers(channel?: string) {
      const options: Options<ListConsumersData> = { client };
      if (channel !== undefined) {
        options.query = { channel };
      }
      const result = await executeGenerated(
        () => listConsumers(options),
        'Failed to list consumers'
      );
      return result.data;
    },
    async disconnectConsumer(connectionId: string, query?: DisconnectConsumerData['query']) {
      const options: Options<DisconnectConsumerData> = { client, path: { connectionId } };
      if (query !== undefined) {
        options.query = query;
      }
      const result = await executeGenerated(
        () => disconnectConsumerCall(options),
        'Failed to disconnect consumer'
      );
      return result.data;
    },
  };
}

export type HttpClient = ReturnType<typeof createHttpClient>;
