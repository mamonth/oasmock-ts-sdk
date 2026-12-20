import { DEFAULT_ASYNC_PROTOCOL, VALID_DROP_KIND_SET, VALID_DROP_KINDS } from '../constants';
import { OASMockValidationError } from '../errors';
import type { IAsyncExampleRequest, TAsyncConditions, TAsyncProtocol, TDropKind } from '../types';
import {
  referencesEventContext,
  validateEventConditions,
  validateReplyConditions,
} from './async-conditions';
import { resolveDelayMs, resolveIntervalMs, resolveTtlSeconds } from './duration';
import { assertRequiredString, isRecord } from './guards';
import { normalizeHeaders } from './headers';
import {
  validateAsyncProtocol,
  validateAsyncResponseCode,
  validateConditionValues,
  validateOptionalBoolean,
} from './validation';

/**
 * Async example request with validated and resolved wire-ready values.
 */
export interface INormalizedAsyncExampleRequest
  extends Omit<IAsyncExampleRequest, 'delay' | 'ttl' | 'drop' | 'headers'> {
  delay?: number;
  ttl?: number;
  drop?: TDropKind;
  headers?: Record<string, string>;
}

/**
 * Shared validation messages for normalized async example requests.
 */
export const ASYNC_REQUEST_MESSAGES = {
  intervalConditionsUnsupported: 'Interval examples are single-trigger and cannot have conditions',
  dropEmissionUnsupported:
    'drop is valid only for reply/response examples, not interval/emission/event-context examples',
} as const;

/**
 * Validates a drop kind against the values accepted by the server.
 */
export function resolveDropKind(drop: TDropKind): TDropKind {
  if (!VALID_DROP_KIND_SET.has(drop)) {
    throw new OASMockValidationError({
      message: `Invalid drop kind: ${String(drop)}. Must be one of: ${VALID_DROP_KINDS.join(', ')}`,
    });
  }
  return drop;
}

function normalizeConditions(value: unknown): TAsyncConditions | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) {
    throw new OASMockValidationError({ message: 'Async example conditions must be an object' });
  }
  const conditions = value as TAsyncConditions;
  validateConditionValues(conditions, 'async condition');
  return Object.keys(conditions).length > 0 ? conditions : undefined;
}

function resolveRequestIntervalMs(value: unknown): number {
  if (typeof value !== 'number') {
    throw new OASMockValidationError({
      message: `Invalid interval: ${String(value)}. Interval must be a positive whole number of milliseconds`,
    });
  }
  return resolveIntervalMs(value);
}

function resolveExampleDrop(drop: TDropKind, isEmission: boolean): TDropKind {
  const resolved = resolveDropKind(drop);
  if (isEmission) {
    throw new OASMockValidationError({
      message: ASYNC_REQUEST_MESSAGES.dropEmissionUnsupported,
    });
  }
  return resolved;
}

function eventIdentityName(conditions: TAsyncConditions): string | undefined {
  const value = conditions['{$event.name}'];
  return typeof value === 'string' ? value : undefined;
}

/**
 * Rejects match conditions on interval examples.
 */
export function assertIntervalConditionsAllowed(
  interval: number | undefined,
  conditions: TAsyncConditions | undefined
): void {
  if (interval !== undefined && conditions !== undefined) {
    throw new OASMockValidationError({
      message: ASYNC_REQUEST_MESSAGES.intervalConditionsUnsupported,
    });
  }
}

function validateConditions(conditions: TAsyncConditions, protocol: TAsyncProtocol): boolean {
  if (referencesEventContext(conditions)) {
    validateEventConditions(conditions, eventIdentityName(conditions), protocol);
    return true;
  }
  validateReplyConditions(conditions, protocol);
  return false;
}

function assignResolved<T extends object, K extends keyof T>(
  target: T,
  key: K,
  value: T[K] | undefined
): void {
  if (value === undefined) {
    delete target[key];
  } else {
    target[key] = value;
  }
}

function resolveDuration<T>(
  resolver: (value: T) => number,
  value: T | undefined
): number | undefined {
  return value !== undefined ? resolver(value) : undefined;
}

/**
 * Validates and normalizes a low-level async example request using the same
 * invariants as the AsyncAPI builders. Returns resolved delay/ttl/interval and
 * a validated drop kind; server validation remains authoritative.
 */
export function normalizeAsyncExampleRequest(
  params: IAsyncExampleRequest
): INormalizedAsyncExampleRequest {
  if (!isRecord(params)) {
    throw new OASMockValidationError({ message: 'Async example request must be an object' });
  }
  const {
    channel,
    conditions: rawConditions,
    interval: rawInterval,
    delay: rawDelay,
    ttl: rawTtl,
    drop: rawDrop,
    headers: rawHeaders,
    protocol: rawProtocol,
    once: rawOnce,
    validate: rawValidate,
    ...rest
  } = params;
  assertRequiredString(channel, 'Channel must be a non-empty string');
  const protocol =
    rawProtocol === undefined ? DEFAULT_ASYNC_PROTOCOL : validateAsyncProtocol(rawProtocol);
  if (params.code !== undefined) validateAsyncResponseCode(params.code);
  validateOptionalBoolean(rawOnce, 'Async example once');
  validateOptionalBoolean(rawValidate, 'Async example validate');
  const headers = normalizeHeaders(rawHeaders, 'Response headers');
  const conditions = normalizeConditions(rawConditions);
  const interval = resolveDuration(resolveRequestIntervalMs, rawInterval);
  assertIntervalConditionsAllowed(interval, conditions);

  const isEvent = conditions !== undefined && validateConditions(conditions, protocol);
  const drop =
    rawDrop !== undefined
      ? resolveExampleDrop(rawDrop, interval !== undefined || isEvent)
      : undefined;

  const normalized: INormalizedAsyncExampleRequest = { channel, ...rest, protocol };
  assignResolved(normalized, 'conditions', conditions);
  assignResolved(normalized, 'interval', interval);
  assignResolved(normalized, 'delay', resolveDuration(resolveDelayMs, rawDelay));
  assignResolved(normalized, 'ttl', resolveDuration(resolveTtlSeconds, rawTtl));
  assignResolved(normalized, 'drop', drop);
  assignResolved(normalized, 'headers', headers);
  assignResolved(normalized, 'once', rawOnce);
  assignResolved(normalized, 'validate', rawValidate);
  return normalized;
}
