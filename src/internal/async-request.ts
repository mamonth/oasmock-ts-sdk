import { DEFAULT_ASYNC_PROTOCOL, VALID_DROP_KIND_SET, VALID_DROP_KINDS } from '../constants';
import { OASMockValidationError } from '../errors';
import type {
  IAsyncExampleRequest,
  TAsyncConditions,
  TAsyncProtocol,
  TDropKind,
  TDuration,
} from '../types';
import {
  referencesEventContext,
  validateEventConditions,
  validateReplyConditions,
} from './async-conditions';
import { resolveDelayMs, resolveIntervalMs, resolveTtlSeconds } from './duration';

/**
 * Async example request with validated and resolved wire-ready values.
 */
export interface INormalizedAsyncExampleRequest
  extends Omit<IAsyncExampleRequest, 'delay' | 'ttl' | 'drop'> {
  delay?: number;
  ttl?: number;
  drop?: TDropKind;
}

/**
 * Validates a drop kind against the values accepted by the server.
 */
export function resolveDropKind(drop: TDropKind): TDropKind {
  if (!VALID_DROP_KIND_SET.has(drop)) {
    throw new OASMockValidationError(
      `Invalid drop kind: ${String(drop)}. Must be one of: ${VALID_DROP_KINDS.join(', ')}`
    );
  }
  return drop;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeConditions(value: unknown): TAsyncConditions | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) {
    throw new OASMockValidationError('Async example conditions must be an object');
  }
  return Object.keys(value).length > 0 ? value : undefined;
}

function resolveRequestIntervalMs(value: unknown): number {
  if (typeof value !== 'number') {
    throw new OASMockValidationError(
      `Invalid interval: ${String(value)}. Interval must be a positive whole number of milliseconds`
    );
  }
  return resolveIntervalMs(value);
}

function resolveExampleDrop(drop: TDropKind, isEmission: boolean): TDropKind {
  const resolved = resolveDropKind(drop);
  if (isEmission) {
    throw new OASMockValidationError(
      'drop is valid only for reply/response examples, not interval/emission/event-context examples'
    );
  }
  return resolved;
}

function eventIdentityName(conditions: TAsyncConditions): string | undefined {
  const value = conditions['{$event.name}'];
  return typeof value === 'string' ? value : undefined;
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

function resolveDuration(
  resolver: (value: TDuration) => number,
  value: TDuration | undefined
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
    throw new OASMockValidationError('Async example request must be an object');
  }
  const {
    conditions: rawConditions,
    interval: rawInterval,
    delay: rawDelay,
    ttl: rawTtl,
    drop: rawDrop,
    protocol: rawProtocol,
    ...rest
  } = params;
  const protocol = rawProtocol ?? DEFAULT_ASYNC_PROTOCOL;
  const conditions = normalizeConditions(rawConditions);
  const interval = resolveDuration(resolveRequestIntervalMs, rawInterval);

  if (interval !== undefined && conditions !== undefined) {
    throw new OASMockValidationError(
      'Interval examples are single-trigger and cannot have conditions'
    );
  }

  const isEvent = conditions !== undefined && validateConditions(conditions, protocol);
  const drop =
    rawDrop !== undefined
      ? resolveExampleDrop(rawDrop, interval !== undefined || isEvent)
      : undefined;

  const normalized: INormalizedAsyncExampleRequest = { ...rest, protocol };
  assignResolved(normalized, 'conditions', conditions);
  assignResolved(normalized, 'interval', interval);
  assignResolved(normalized, 'delay', resolveDuration(resolveDelayMs, rawDelay));
  assignResolved(normalized, 'ttl', resolveDuration(resolveTtlSeconds, rawTtl));
  assignResolved(normalized, 'drop', drop);
  return normalized;
}
