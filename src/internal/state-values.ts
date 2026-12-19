import { OASMockValidationError } from '../errors';
import type { TStateValues } from '../types';

const STATE_OPERATOR_KEYS = ['value', 'increment', 'append', 'merge'] as const;
const STATE_OPERATOR_KEY_SET = new Set<string>(STATE_OPERATOR_KEYS);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasOperatorKey(entry: Record<string, unknown>): boolean {
  return Object.keys(entry).some((key) => STATE_OPERATOR_KEY_SET.has(key));
}

function invalidStateValue(key: string, detail: string): OASMockValidationError {
  return new OASMockValidationError(`Invalid state value for "${key}": ${detail}`);
}

function validateOperatorEntry(key: string, entry: Record<string, unknown>): void {
  if (Object.hasOwn(entry, 'value') && entry.value === undefined) {
    throw invalidStateValue(key, 'value must not be undefined');
  }
  if (
    Object.hasOwn(entry, 'increment') &&
    (typeof entry.increment !== 'number' || !Number.isFinite(entry.increment))
  ) {
    throw invalidStateValue(key, 'increment must be a finite number');
  }
  if (Object.hasOwn(entry, 'append') && !Array.isArray(entry.append)) {
    throw invalidStateValue(key, 'append must be an array');
  }
  if (Object.hasOwn(entry, 'merge') && !isPlainObject(entry.merge)) {
    throw invalidStateValue(key, 'merge must be a non-null plain object');
  }
}

/**
 * Validates state write values before they are sent to the server. Rejects
 * non-object value maps, undefined entries, and malformed operator objects.
 */
export function validateStateValues(values: TStateValues): void {
  if (!isRecord(values)) {
    throw new OASMockValidationError('Invalid state values: expected a non-null object');
  }

  for (const [key, entry] of Object.entries(values as Record<string, unknown>)) {
    if (entry === undefined) {
      throw invalidStateValue(key, 'value must not be undefined');
    }
    if (isRecord(entry) && hasOperatorKey(entry)) {
      validateOperatorEntry(key, entry);
    }
  }
}
