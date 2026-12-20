import { MAX_DELAY_MS } from '../constants';
import { OASMockValidationError } from '../errors';
import type { TDuration, TDurationMs, TDurationSec, TDurationString } from '../types';

const DURATION_PATTERN = /^(\d+(?:\.\d+)?)\s*(ms|s|m|h|d)$/;

/**
 * Milliseconds per supported duration string unit.
 */
const DURATION_UNIT_MS = {
  ms: 1,
  s: 1000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
} as const;

type TParseUnit = 'milliseconds' | 'seconds';

interface IDurationParsePolicy {
  readonly unit: TParseUnit;
  readonly fromStringMs: (milliseconds: number) => number;
}

const MS_DURATION_POLICY: IDurationParsePolicy = {
  unit: 'milliseconds',
  fromStringMs: (milliseconds) => milliseconds,
};

const SECONDS_DURATION_POLICY: IDurationParsePolicy = {
  unit: 'seconds',
  fromStringMs: (milliseconds) => milliseconds / 1000,
};

function parseDurationStringMs(value: string): number {
  const match = value.match(DURATION_PATTERN);
  if (!match) {
    throw new OASMockValidationError({
      message: `Invalid duration: ${value}. Expected format like '500ms', '1s', '2m', '1h'`,
    });
  }

  const amount = parseFloat(match[1] as string);
  const unit = match[2] as keyof typeof DURATION_UNIT_MS;
  const multiplier = DURATION_UNIT_MS[unit];
  if (multiplier === undefined) {
    throw new OASMockValidationError({ message: `Unsupported duration unit: ${unit}` });
  }
  return amount * multiplier;
}

/**
 * Parses a duration under a unit policy: numbers use the policy's native unit,
 * duration strings are parsed to milliseconds and converted by the policy.
 */
function parseDuration(value: unknown, policy: IDurationParsePolicy): number {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) {
      throw new OASMockValidationError({
        message: `Invalid duration: ${value}. Must be a non-negative number of ${policy.unit}`,
      });
    }
    return value;
  }

  if (typeof value !== 'string') {
    throw new OASMockValidationError({
      message: `Invalid duration: ${String(value)}. Expected a number of ${policy.unit} or a duration string like '500ms', '1s', '2m', '1h'`,
    });
  }

  return policy.fromStringMs(parseDurationStringMs(value));
}

/**
 * Converts a duration into milliseconds. Numbers are treated as milliseconds
 * (the server-native unit for delay/interval); strings are parsed by unit.
 */
export function parseDurationToMs(value: TDuration): number {
  return parseDuration(value, MS_DURATION_POLICY);
}

/**
 * Converts a duration into seconds. Numbers are treated as seconds
 * (the server-native unit for ttl); strings are parsed by unit.
 */
export function parseDurationToSeconds(value: TDuration): number {
  return parseDuration(value, SECONDS_DURATION_POLICY);
}

/**
 * Parses a delay value into whole milliseconds: integer numbers are accepted
 * as-is and duration strings are rounded to the nearest millisecond.
 */
function parseDelayMilliseconds(value: TDurationString | TDurationMs): number {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || !Number.isInteger(value)) {
      throw new OASMockValidationError({
        message: `Invalid delay: ${value}. Numeric delay must be a non-negative integer number of milliseconds`,
      });
    }
    return value;
  }

  return Math.round(parseDurationToMs(value));
}

interface IBoundedDurationPolicy {
  readonly parse: (value: TDuration) => number;
  readonly accepts: (resolved: number) => boolean;
  readonly errorMessage: (value: TDuration) => string;
}

/**
 * Applies one bounded-duration policy: parse/resolve, then validate the result.
 */
function resolveBoundedDuration(value: TDuration, policy: IBoundedDurationPolicy): number {
  const resolved = policy.parse(value);
  if (!policy.accepts(resolved)) {
    throw new OASMockValidationError({ message: policy.errorMessage(value) });
  }
  return resolved;
}

const DELAY_POLICY: IBoundedDurationPolicy = {
  parse: parseDelayMilliseconds,
  accepts: (milliseconds) =>
    Number.isFinite(milliseconds) && milliseconds >= 0 && milliseconds <= MAX_DELAY_MS,
  errorMessage: (value) => `Invalid delay: ${value}. Must be between 0 and ${MAX_DELAY_MS} ms`,
};

const DELIVERY_DELAY_POLICY: IBoundedDurationPolicy = {
  parse: parseDelayMilliseconds,
  accepts: (milliseconds) => Number.isFinite(milliseconds) && milliseconds >= 0,
  errorMessage: (value) =>
    `Invalid delay: ${value}. Must be a non-negative whole number of milliseconds`,
};

const INTERVAL_POLICY: IBoundedDurationPolicy = {
  parse: (value) => (typeof value === 'number' ? value : parseDurationToMs(value)),
  accepts: (milliseconds) =>
    Number.isFinite(milliseconds) && Number.isInteger(milliseconds) && milliseconds >= 1,
  errorMessage: (value) =>
    `Invalid interval: ${value}. Interval must be a positive whole number of milliseconds`,
};

const TTL_POLICY: IBoundedDurationPolicy = {
  parse: parseDurationToSeconds,
  accepts: (seconds) => Number.isInteger(seconds),
  errorMessage: () => 'ttl must be a whole number of seconds',
};

/**
 * Resolves a millisecond duration to a whole-millisecond local delay in
 * 0..86400000 ms. Numbers must be integer milliseconds; strings are rounded
 * to the nearest ms.
 */
export function resolveDelayMs(value: TDurationString | TDurationMs): number {
  return resolveBoundedDuration(value, DELAY_POLICY);
}

/**
 * Resolves a millisecond duration to a non-negative whole-millisecond delivery
 * delay with no upper bound (fireEvent/pushToChannel). Numbers must be integer
 * milliseconds; strings are rounded to the nearest ms.
 */
export function resolveDeliveryDelayMs(value: TDurationString | TDurationMs): number {
  return resolveBoundedDuration(value, DELIVERY_DELAY_POLICY);
}

/**
 * Resolves a millisecond duration to a positive whole-millisecond interval.
 */
export function resolveIntervalMs(value: TDurationString | TDurationMs): number {
  return resolveBoundedDuration(value, INTERVAL_POLICY);
}

/**
 * Resolves a seconds duration to a non-negative integer number of seconds (ttl).
 * Throws for durations that are not whole seconds.
 */
export function resolveTtlSeconds(value: TDurationString | TDurationSec): number {
  return resolveBoundedDuration(value, TTL_POLICY);
}
