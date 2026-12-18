import { DEFAULT_ASYNC_PROTOCOL, VALID_DROP_KINDS } from '../constants';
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
  if (!VALID_DROP_KINDS.includes(drop as (typeof VALID_DROP_KINDS)[number])) {
    throw new Error(`Invalid drop kind: ${String(drop)}. Must be one of: reset, close`);
  }
  return drop;
}

function hasConditions(conditions: TAsyncConditions | undefined): conditions is TAsyncConditions {
  return conditions !== undefined && Object.keys(conditions).length > 0;
}

function resolveRequestIntervalMs(value: unknown): number {
  if (typeof value !== 'number') {
    throw new Error(
      `Invalid interval: ${String(value)}. Interval must be a positive whole number of milliseconds`
    );
  }
  return resolveIntervalMs(value);
}

function resolveExampleDrop(drop: TDropKind, isEmission: boolean): TDropKind {
  const resolved = resolveDropKind(drop);
  if (isEmission) {
    throw new Error(
      'drop is valid only for reply/response examples, not interval/emission/event-context examples'
    );
  }
  return resolved;
}

function validateConditions(conditions: TAsyncConditions, protocol: TAsyncProtocol): boolean {
  if (referencesEventContext(conditions)) {
    validateEventConditions(conditions, undefined, protocol);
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
  const {
    conditions: rawConditions,
    interval: rawInterval,
    delay: rawDelay,
    ttl: rawTtl,
    drop: rawDrop,
    ...rest
  } = params;
  const protocol = rest.protocol ?? DEFAULT_ASYNC_PROTOCOL;
  const conditions = hasConditions(rawConditions) ? rawConditions : undefined;
  const interval = resolveDuration(resolveRequestIntervalMs, rawInterval);

  if (interval !== undefined && conditions !== undefined) {
    throw new Error('Interval examples are single-trigger and cannot have conditions');
  }

  const isEvent = conditions !== undefined && validateConditions(conditions, protocol);
  const drop =
    rawDrop !== undefined
      ? resolveExampleDrop(rawDrop, interval !== undefined || isEvent)
      : undefined;

  const normalized: INormalizedAsyncExampleRequest = { ...rest };
  assignResolved(normalized, 'conditions', conditions);
  assignResolved(normalized, 'interval', interval);
  assignResolved(normalized, 'delay', resolveDuration(resolveDelayMs, rawDelay));
  assignResolved(normalized, 'ttl', resolveDuration(resolveTtlSeconds, rawTtl));
  assignResolved(normalized, 'drop', drop);
  return normalized;
}
