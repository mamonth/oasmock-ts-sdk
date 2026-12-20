import {
  CONSUMER_PROTOCOL_SET,
  CONSUMER_PROTOCOLS,
  HTTP_METHOD_SET,
  HTTP_METHODS,
  MAX_RESPONSE_CODE,
  MIN_RESPONSE_CODE,
  VALID_PROTOCOL_SET,
  VALID_PROTOCOLS,
} from '../constants';
import { OASMockValidationError } from '../errors';
import type {
  IRequestConditions,
  IResponseData,
  TAsyncProtocol,
  TConsumerProtocol,
  TMethod,
} from '../types';
import { assertKnownKeys, assertRecord, assertRequiredCallableMethods, isRecord } from './guards';
import { assertHeaderRecord } from './headers';
import type {
  IAsyncChannelActions,
  IAsyncExampleRegistrar,
  IConsumerActions,
  IExampleRegistrar,
} from './ports';

/**
 * Validates a request path must be a non-empty string.
 */
export function validateRequestPath(value: unknown, label = 'Request path'): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new OASMockValidationError({ message: `${label} must be a non-empty string` });
  }
  return value;
}

/**
 * Validates an optional request method against the OpenAPI HTTP method enum.
 */
export function validateRequestMethod(value: unknown): TMethod | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !HTTP_METHOD_SET.has(value)) {
    throw new OASMockValidationError({
      message: `Invalid request method: ${String(value)}. Must be one of: ${HTTP_METHODS.join(', ')}`,
    });
  }
  return value as TMethod;
}

/**
 * Validates an async transport protocol against the OpenAPI enum.
 */
export function validateAsyncProtocol(value: unknown): TAsyncProtocol {
  if (typeof value !== 'string' || !VALID_PROTOCOL_SET.has(value)) {
    throw new OASMockValidationError({
      message: `Invalid async protocol: ${String(value)}. Must be one of: ${VALID_PROTOCOLS.join(', ')}`,
    });
  }
  return value as TAsyncProtocol;
}

/**
 * Validates an async consumer transport protocol against the consumer enum.
 */
export function validateConsumerProtocol(value: unknown): TConsumerProtocol {
  if (typeof value !== 'string' || !CONSUMER_PROTOCOL_SET.has(value)) {
    throw new OASMockValidationError({
      message: `Invalid consumer protocol: ${String(value)}. Must be one of: ${CONSUMER_PROTOCOLS.join(', ')}`,
    });
  }
  return value as TConsumerProtocol;
}

/**
 * Validates that an optional value is a string when present.
 */
export function validateOptionalString(value: unknown, label: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw new OASMockValidationError({ message: `${label} must be a string` });
  }
  return value;
}

const CONSUMER_ACTION_METHODS = ['disconnectConsumer', 'pushToChannel'] as const;
const ASYNC_EXAMPLE_REGISTRAR_METHODS = ['addAsyncExample'] as const;
const ASYNC_CHANNEL_ACTION_METHODS = [
  'addAsyncExample',
  'pushToChannel',
  'getConsumerList',
] as const;
const EXAMPLE_REGISTRAR_METHODS = ['setExample'] as const;

/**
 * Validates the narrow SDK actions port used by MockSDKConsumer.
 */
export function validateConsumerActions(value: unknown): IConsumerActions {
  assertRequiredCallableMethods(value, 'Consumer SDK actions', CONSUMER_ACTION_METHODS);
  return value as IConsumerActions;
}

/**
 * Validates the narrow SDK registrar port used by async example builders.
 */
export function validateAsyncExampleRegistrar(value: unknown): IAsyncExampleRegistrar {
  assertRequiredCallableMethods(
    value,
    'Async example SDK registrar',
    ASYNC_EXAMPLE_REGISTRAR_METHODS
  );
  return value as IAsyncExampleRegistrar;
}

/**
 * Validates the narrow SDK actions port used by MockSDKAsyncChannel.
 */
export function validateAsyncChannelActions(value: unknown): IAsyncChannelActions {
  assertRequiredCallableMethods(value, 'Async channel SDK actions', ASYNC_CHANNEL_ACTION_METHODS);
  return value as IAsyncChannelActions;
}

/**
 * Validates the narrow example registrar port used by MockSDKRequest.
 */
export function validateExampleRegistrar(value: unknown): IExampleRegistrar {
  assertRequiredCallableMethods(value, 'SDK', EXAMPLE_REGISTRAR_METHODS);
  return value as IExampleRegistrar;
}

/**
 * Checks a condition value against the OpenAPI condition value union
 * (string, finite number, boolean, or JSON object; arrays and null are invalid).
 */
export function validateConditionValue(
  value: unknown,
  conditionKey: string,
  label = 'condition'
): void {
  const valid =
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value)) ||
    isRecord(value);
  if (!valid) {
    throw new OASMockValidationError({
      message: `Invalid ${label} value for "${conditionKey}": expected a string, number, boolean, or object`,
    });
  }
}

/**
 * Validates every key/value pair of a condition map.
 */
export function validateConditionValues(
  conditions: Record<string, unknown>,
  label = 'condition'
): void {
  for (const [key, value] of Object.entries(conditions)) {
    if (key.trim().length === 0) {
      throw new OASMockValidationError({
        message: `Invalid ${label} key: must be a non-empty string`,
      });
    }
    validateConditionValue(value, key, label);
  }
}

/**
 * Validates sync request conditions: non-object maps, path/method enums, and
 * condition value shapes are rejected locally.
 */
export function validateRequestConditions(value: unknown): IRequestConditions {
  const record = assertRecord<IRequestConditions>(value, 'Request conditions');
  validateRequestPath(record.path, 'Request conditions path');
  validateRequestMethod(record.method);
  const { path: _path, method: _method, ...extraConditions } = record;
  validateConditionValues(extraConditions, 'condition');
  return record;
}

/**
 * Validates a sync example response status code. The OpenAPI ExampleResponse
 * schema requires an integer but specifies the 100..599 range only for
 * AsyncAPI targets, so sync examples are not range-restricted locally.
 */
export function validateSyncResponseCode(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new OASMockValidationError({
      message: `Invalid response code: ${String(value)}. Must be an integer`,
    });
  }
  return value;
}

/**
 * Validates an AsyncAPI response status code against the OpenAPI 100..599
 * range required for AsyncAPI targets.
 */
export function validateAsyncResponseCode(value: unknown): number {
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < MIN_RESPONSE_CODE ||
    value > MAX_RESPONSE_CODE
  ) {
    throw new OASMockValidationError({
      message: `Invalid response code: ${String(value)}. Must be an integer between ${MIN_RESPONSE_CODE} and ${MAX_RESPONSE_CODE}`,
    });
  }
  return value;
}

/**
 * Validates that an optional value is a boolean when present.
 */
export function validateOptionalBoolean(value: unknown, label: string): void {
  if (value !== undefined && typeof value !== 'boolean') {
    throw new OASMockValidationError({ message: `${label} must be a boolean` });
  }
}

const RESPONSE_DATA_KEYS = [
  'once',
  'validate',
  'ttl',
  'code',
  'body',
  'headers',
  'delay',
  'drop',
] as const;

/**
 * Validates sync response data before mapping it to the wire format.
 */
export function validateResponseData(value: unknown): IResponseData {
  const data = assertRecord<IResponseData>(value, 'Response data');
  assertKnownKeys(
    data as unknown as Record<string, unknown>,
    RESPONSE_DATA_KEYS,
    'response data key'
  );
  if (data.code !== undefined) validateSyncResponseCode(data.code);
  validateOptionalBoolean(data.once, 'Response data once');
  validateOptionalBoolean(data.validate, 'Response data validate');
  if (data.headers !== undefined) assertHeaderRecord(data.headers, 'Response headers');
  return data;
}
