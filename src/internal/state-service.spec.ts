/*
Scenario: Validating and mapping state service endpoints
Given mocked HTTP client responses
When state service operations run
Then validation, namespace targeting, action errors, and response parsing are enforced
*/

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OASMockApiError, OASMockValidationError } from '../errors';
import { captureRejection } from '../test-support/errors';
import type { TStateValues } from '../types';
import { StateService } from './state-service';

type TStateClient = ConstructorParameters<typeof StateService>[0];

const client = {
  listState: vi.fn(),
  getStateNamespace: vi.fn(),
  setStateValues: vi.fn(),
  clearStateNamespace: vi.fn(),
  clearAllState: vi.fn(),
};

function service(): StateService {
  return new StateService(client as unknown as TStateClient);
}

beforeEach(() => {
  for (const call of Object.values(client)) call.mockReset();
});

describe('StateService reads', () => {
  /*
  Scenario: Listing parsed state snapshots
  Given the client returns namespaced state maps or no response
  When list runs
  Then object namespaces are returned and absent responses become an empty snapshot
  */
  it.each<[string, unknown, unknown]>([
    ['namespaced snapshot', { data: { '/v1': { count: 1 } } }, { '/v1': { count: 1 } }],
    ['empty response', undefined, {}],
    ['absent data', { data: undefined }, {}],
  ])('should list %s', async (_name, response, expected) => {
    client.listState.mockResolvedValue(response);

    await expect(service().list()).resolves.toEqual(expected);
  });

  /*
  Scenario: Rejecting malformed state snapshot response shapes
  Given non-object responses, non-object data, or non-object namespace maps
  When list runs
  Then it rejects with OASMockApiError
  */
  it.each<[string, unknown]>([
    ['null response', null],
    ['array response', []],
    ['string response', 'payload'],
    ['array data', { data: [] }],
    ['null namespace value', { data: { '/v1': null } }],
  ])('should reject malformed %s', async (_name, response) => {
    client.listState.mockResolvedValue(response);

    await expect(service().list()).rejects.toBeInstanceOf(OASMockApiError);
  });

  /*
  Scenario: Getting a normalized namespace state map
  Given optional namespace strings with trailing slashes or omission
  When get runs
  Then the normalized namespace reaches the client and data is returned
  */
  it.each<[string, string | undefined, string]>([
    ['omitted namespace', undefined, ''],
    ['root namespace', '', ''],
    ['slash namespace with trailing slash', '/v1/', '/v1'],
    ['nested namespace with trailing slash', '/v1/users/', '/v1/users'],
  ])('should get %s', async (_name, namespace, expectedNamespace) => {
    client.getStateNamespace.mockResolvedValue({ data: { key: 'value' } });

    const result = await service().get(namespace);

    expect(client.getStateNamespace).toHaveBeenCalledWith(expectedNamespace);
    expect(result).toEqual({ key: 'value' });
  });

  /*
  Scenario: Rejecting malformed state map responses
  Given a primitive or malformed namespace response
  When get runs
  Then it rejects with OASMockApiError
  */
  it.each<[string, unknown]>([
    ['null response', null],
    ['array response', []],
    ['non-object data', { data: 'state' }],
  ])('should get reject %s', async (_name, response) => {
    client.getStateNamespace.mockResolvedValue(response);

    await expect(service().get('/v1')).rejects.toBeInstanceOf(OASMockApiError);
  });
});

describe('StateService writes', () => {
  /*
  Scenario: Validating state values before writing
  Given empty or malformed state maps
  When set runs
  Then validation rejects before calling the HTTP client
  */
  it.each<[string, Record<string, unknown>]>([
    ['empty map', {}],
    ['undefined entry', { value: undefined }],
    ['invalid winning operator', { count: { increment: ' 2 ', append: [] } }],
  ])('should reject %s before HTTP', async (_name, values) => {
    await expect(service().set(values as TStateValues)).rejects.toBeInstanceOf(
      OASMockValidationError
    );
    expect(client.setStateValues).not.toHaveBeenCalled();
  });

  /*
  Scenario: Forwarding mixed and numeric-string state operators
  Given server-compatible operator values with co-present keys and numeric strings
  When set runs with a success response
  Then the client receives the values unchanged
  */
  it('should forward server-compatible mixed operator values', async () => {
    client.setStateValues.mockResolvedValue({ success: true });
    const values = {
      count: { increment: '2', append: 'ignored' },
      config: { value: 4, increment: 'nope' },
    } as unknown as TStateValues;

    await service().set(values);

    expect(client.setStateValues).toHaveBeenCalledWith('', values);
  });

  /*
  Scenario: Writing state to a normalized namespace
  Given valid values and an optional namespace
  When set runs with a success response
  Then the client receives the normalized namespace and values
  */
  it.each<[string, string | undefined, string]>([
    ['omitted namespace', undefined, ''],
    ['trimmed slash namespace', '/v1/', '/v1'],
  ])('should set %s', async (_name, namespace, expectedNamespace) => {
    client.setStateValues.mockResolvedValue({ success: true });

    await service().set({ count: { increment: 1 } }, namespace);

    expect(client.setStateValues).toHaveBeenCalledWith(expectedNamespace, {
      count: { increment: 1 },
    });
  });

  /*
  Scenario: Rejecting failed state write actions
  Given an API action response with success false
  When set runs
  Then it throws OASMockApiError with the action message
  */
  it('should reject failed set actions', async () => {
    client.setStateValues.mockResolvedValue({ success: false });

    const error = await captureRejection<OASMockApiError>(() => service().set({ key: 'value' }));

    expect(error).toBeInstanceOf(OASMockApiError);
    expect(error.message).toBe('Failed to set state');
  });

  /*
  Scenario: Clearing one state namespace
  Given a raw namespace with a trailing slash
  When clearNamespace runs successfully
  Then the client receives the normalized namespace
  */
  it('should clear a namespace using its normalized form', async () => {
    client.clearStateNamespace.mockResolvedValueOnce({ success: true });

    await service().clearNamespace('/v1/');

    expect(client.clearStateNamespace).toHaveBeenCalledWith('/v1');
  });

  /*
  Scenario: Reporting failed namespace clearing
  Given a failed clearNamespace action for a raw namespace
  When clearNamespace runs
  Then it throws OASMockApiError naming the raw namespace
  */
  it('should report raw namespace failures', async () => {
    client.clearStateNamespace.mockResolvedValueOnce({ success: false });

    const error = await captureRejection<OASMockApiError>(() => service().clearNamespace('/v1/'));

    expect(error).toBeInstanceOf(OASMockApiError);
    expect(error.message).toBe('Failed to clear state namespace: /v1/');
  });

  /*
  Scenario: Clearing all state
  Given a successful clearAll action response
  When clearAll runs
  Then it resolves without an error
  */
  it('should clear all state', async () => {
    client.clearAllState.mockResolvedValueOnce({ success: true });

    await expect(service().clearAll()).resolves.toBeUndefined();
  });

  /*
  Scenario: Reporting a failed clear-all action
  Given a failed clearAll action response
  When clearAll runs
  Then it throws OASMockApiError with the clear-all message
  */
  it('should wrap clear-all failures', async () => {
    client.clearAllState.mockResolvedValueOnce({ success: false });

    const error = await captureRejection<OASMockApiError>(() => service().clearAll());

    expect(error).toBeInstanceOf(OASMockApiError);
    expect(error.message).toBe('Failed to clear all state');
  });
});
