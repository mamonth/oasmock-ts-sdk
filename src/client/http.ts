import { normalizeBaseUrl } from '../internal/url';
import {
  createExample,
  deleteExample as deleteExampleCall,
  disconnectConsumer as disconnectConsumerCall,
  fireEvent as fireEventCall,
  getRequests,
  listConsumers,
  type Options,
  postMessage,
} from './generated';
import { createClient, createConfig } from './generated/client';
import type {
  AddExampleRequest,
  ClearAllStateResponses,
  ClearStateNamespaceResponses,
  DisconnectConsumerData,
  FireEventRequest,
  GetRequestsData,
  GetStateNamespaceResponses,
  ListConsumersData,
  ListStateResponses,
  MessagesRequest,
  SetEmptyNamespaceStateErrors,
  SetEmptyNamespaceStateResponses,
  SetStateValueErrors,
  SetStateValueResponses,
  StateWriteRequest,
} from './generated/types.gen';

/**
 * Error thrown when the OASMock control API responds with an error payload.
 */
export class OASMockApiError extends Error {
  readonly status?: number;
  readonly details?: unknown;

  constructor(message: string, status?: number, details?: unknown) {
    super(message);
    this.name = 'OASMockApiError';
    this.status = status;
    this.details = details;
  }
}

interface ApiResult {
  error?: unknown;
  response?: { status?: number };
}

function extractErrorMessage(error: unknown): string | undefined {
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object' && 'error' in error) {
    const value = (error as { error?: unknown }).error;
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return undefined;
}

function throwApiError(result: ApiResult, fallback: string): never {
  throw new OASMockApiError(
    extractErrorMessage(result.error) ?? fallback,
    result.response?.status,
    result.error
  );
}

function assertNoError(result: ApiResult, fallback: string): void {
  if (result.error !== undefined) {
    throwApiError(result, fallback);
  }
}

function stateNamespaceUrl(namespace: string): string {
  if (!namespace) return '/state/';
  const encoded = namespace.split('/').map((segment) => encodeURIComponent(segment));
  return `/state/${encoded.join('/')}`;
}

const stateWriteHeaders = { 'Content-Type': 'application/json' };

/**
 * Creates an HTTP client wrapping the generated OASMock control API.
 */
export function createHttpClient(baseUrl: string) {
  const client = createClient(
    createConfig({
      baseUrl: normalizeBaseUrl(baseUrl),
    })
  );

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
      const result = await client.get<ListStateResponses, unknown>({ url: '/state' });
      assertNoError(result, 'Failed to list state');
      return result.data;
    },
    async getStateNamespace(namespace: string) {
      const result = await client.get<GetStateNamespaceResponses, unknown>({
        url: stateNamespaceUrl(namespace),
      });
      assertNoError(result, 'Failed to get state');
      return result.data;
    },
    async setStateValues(namespace: string, values: StateWriteRequest['values']) {
      if (!namespace) {
        const result = await client.post<
          SetEmptyNamespaceStateResponses,
          SetEmptyNamespaceStateErrors
        >({
          url: '/state',
          body: { values },
          headers: stateWriteHeaders,
        });
        assertNoError(result, 'Failed to set state');
        return result.data;
      }
      const result = await client.post<SetStateValueResponses, SetStateValueErrors>({
        url: stateNamespaceUrl(namespace),
        body: { values },
        headers: stateWriteHeaders,
      });
      assertNoError(result, 'Failed to set state');
      return result.data;
    },
    async clearStateNamespace(namespace: string) {
      const result = await client.delete<ClearStateNamespaceResponses, unknown>({
        url: stateNamespaceUrl(namespace),
      });
      assertNoError(result, 'Failed to clear state');
      return result.data;
    },
    async clearAllState() {
      const result = await client.delete<ClearAllStateResponses, unknown>({ url: '/state' });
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
