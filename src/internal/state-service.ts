import type { HttpClient } from '../client/http';
import { OASMockApiError } from '../errors';
import type { TStateMap, TStateSnapshot, TStateValues } from '../types';
import { assertActionSuccess } from './api-result';
import { isRecord } from './guards';
import { validateStateValues } from './state-values';
import { normalizeStateNamespace } from './url';

function extractStatePayload(response: unknown, label: string): Record<string, unknown> {
  if (response === undefined) return {};
  if (!isRecord(response)) {
    throw new OASMockApiError({
      message: `Malformed ${label}: expected an object`,
      details: response,
    });
  }
  const data = response.data;
  if (data === undefined) return {};
  if (!isRecord(data)) {
    throw new OASMockApiError({
      message: `Malformed ${label}: data must be an object`,
      details: response,
    });
  }
  return data;
}

function parseStateSnapshot(response: unknown): TStateSnapshot {
  const snapshot = extractStatePayload(response, 'state snapshot response');
  for (const [namespace, value] of Object.entries(snapshot)) {
    if (!isRecord(value)) {
      throw new OASMockApiError({
        message: `Malformed state snapshot: namespace "${namespace}" must be an object`,
        details: response,
      });
    }
  }
  return snapshot as TStateSnapshot;
}

function parseStateMap(response: unknown): TStateMap {
  return extractStatePayload(response, 'state namespace response') as TStateMap;
}

type TStateClient = Pick<
  HttpClient,
  'listState' | 'getStateNamespace' | 'setStateValues' | 'clearStateNamespace' | 'clearAllState'
>;

/**
 * Owns state endpoint validation, namespace targeting, and response parsing.
 */
export class StateService {
  constructor(private readonly client: TStateClient) {}

  /**
   * Lists every state namespace and its values.
   */
  async list(): Promise<TStateSnapshot> {
    const response = await this.client.listState();
    return parseStateSnapshot(response);
  }

  /**
   * Reads one namespace's state. Omitted/empty namespace addresses the empty
   * namespace; trailing slashes are trimmed while a leading slash is preserved
   * as part of the raw schema prefix (e.g. `/v1`).
   */
  async get(namespace?: string): Promise<TStateMap> {
    const normalized = normalizeStateNamespace(namespace);
    const response = await this.client.getStateNamespace(normalized);
    return parseStateMap(response);
  }

  /**
   * Writes values to one namespace (or the empty namespace when omitted).
   */
  async set(values: TStateValues, namespace?: string): Promise<void> {
    validateStateValues(values);
    const normalized = normalizeStateNamespace(namespace);
    const response = await this.client.setStateValues(normalized, values);
    assertActionSuccess(response, 'Failed to set state');
  }

  /**
   * Clears one namespace's state (or the empty namespace when omitted).
   */
  async clearNamespace(namespace?: string): Promise<void> {
    const normalized = normalizeStateNamespace(namespace);
    const response = await this.client.clearStateNamespace(normalized);
    assertActionSuccess(response, `Failed to clear state namespace: ${namespace ?? ''}`);
  }

  /**
   * Removes every state namespace and key.
   */
  async clearAll(): Promise<void> {
    const response = await this.client.clearAllState();
    assertActionSuccess(response, 'Failed to clear all state');
  }
}
