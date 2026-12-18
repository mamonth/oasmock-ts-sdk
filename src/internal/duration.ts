import { MAX_DELAY_MS } from '../constants';
import type { TDuration } from '../types';

const DURATION_PATTERN = /^(\d+(?:\.\d+)?)\s*(ms|s|m|h|d)$/;

function unitToMs(unit: string): number {
  switch (unit) {
    case 'ms':
      return 1;
    case 's':
      return 1000;
    case 'm':
      return 60000;
    case 'h':
      return 3600000;
    case 'd':
      return 86400000;
    default:
      throw new Error(`Unsupported duration unit: ${unit}`);
  }
}

/**
 * Converts a TDuration into milliseconds. Numbers are treated as milliseconds
 * (the server-native unit for delay/interval); strings are parsed by unit.
 */
export function parseDurationToMs(value: TDuration): number {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) {
      throw new Error(`Invalid duration: ${value}. Must be a non-negative number of milliseconds`);
    }
    return value;
  }

  const match = value.match(DURATION_PATTERN);
  if (!match) {
    throw new Error(`Invalid duration: ${value}. Expected format like '500ms', '1s', '2m', '1h'`);
  }

  const amount = parseFloat(match[1] as string);
  const unit = match[2] as string;
  return amount * unitToMs(unit);
}

/**
 * Resolves a TDuration to a whole-millisecond local delay in 0..86400000 ms.
 * Numbers must be integer milliseconds; strings are rounded to the nearest ms.
 */
export function resolveDelayMs(value: TDuration): number {
  let ms: number;

  if (typeof value === 'number') {
    if (!Number.isFinite(value) || !Number.isInteger(value)) {
      throw new Error(
        `Invalid delay: ${value}. Numeric delay must be a non-negative integer number of milliseconds`
      );
    }
    ms = value;
  } else {
    ms = Math.round(parseDurationToMs(value));
  }

  if (!Number.isFinite(ms) || ms < 0 || ms > MAX_DELAY_MS) {
    throw new Error(`Invalid delay: ${value}. Must be between 0 and ${MAX_DELAY_MS} ms`);
  }

  return ms;
}

/**
 * Resolves a TDuration to a positive whole-millisecond interval.
 */
export function resolveIntervalMs(value: TDuration): number {
  const ms = typeof value === 'number' ? value : parseDurationToMs(value);

  if (!Number.isFinite(ms) || !Number.isInteger(ms) || ms < 1) {
    throw new Error(
      `Invalid interval: ${value}. Interval must be a positive whole number of milliseconds`
    );
  }

  return ms;
}

/**
 * Converts a TDuration into seconds. Numbers are treated as seconds
 * (the server-native unit for ttl); strings are parsed by unit.
 */
export function parseDurationToSeconds(value: TDuration): number {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) {
      throw new Error(`Invalid duration: ${value}. Must be a non-negative number of seconds`);
    }
    return value;
  }

  return parseDurationToMs(value) / 1000;
}

/**
 * Resolves a TDuration to a non-negative integer number of seconds (ttl).
 * Throws for durations that are not whole seconds.
 */
export function resolveTtlSeconds(value: TDuration): number {
  const seconds = parseDurationToSeconds(value);
  if (!Number.isInteger(seconds)) {
    throw new Error('ttl must be a whole number of seconds');
  }
  return seconds;
}

/**
 * Validates a numeric ttl expressed in seconds.
 */
export function assertValidTtl(ttl: number | undefined): void {
  if (ttl !== undefined && (!Number.isInteger(ttl) || ttl < 0)) {
    throw new Error('ttl must be a non-negative integer');
  }
}
