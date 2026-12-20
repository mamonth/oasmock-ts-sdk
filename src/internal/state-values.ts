import { OASMockValidationError } from '../errors';
import type { TStateValues } from '../types';
import { isPlainObject, isRecord } from './guards';

type TStateOperatorValidator = (key: string, entry: Record<string, unknown>) => void;

function invalidStateValue(key: string, detail: string): OASMockValidationError {
  return new OASMockValidationError({ message: `Invalid state value for "${key}": ${detail}` });
}

function validateJsonValue(key: string, value: unknown, ancestors: WeakSet<object>): void {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  ) {
    return;
  }

  if (typeof value !== 'object') {
    throw invalidStateValue(key, 'value must be JSON-serializable');
  }

  if (ancestors.has(value)) {
    throw invalidStateValue(key, 'value must not contain circular references');
  }

  if (Array.isArray(value)) {
    ancestors.add(value);
    for (const item of value) {
      validateJsonValue(key, item, ancestors);
    }
    ancestors.delete(value);
    return;
  }

  if (!isPlainObject(value)) {
    throw invalidStateValue(key, 'value must be JSON-serializable');
  }

  ancestors.add(value);
  for (const nested of Object.values(value)) {
    validateJsonValue(key, nested, ancestors);
  }
  ancestors.delete(value);
}

function isNumericString(value: string): boolean {
  if (value.length === 0 || value.trim() !== value) {
    return false;
  }
  return Number.isFinite(Number(value));
}

function isValidIncrement(value: unknown): boolean {
  if (typeof value === 'number') {
    return Number.isFinite(value);
  }
  return typeof value === 'string' && isNumericString(value);
}

function validateIncrement(key: string, value: unknown): void {
  if (!isValidIncrement(value)) {
    throw invalidStateValue(key, 'increment must be a finite number or numeric string');
  }
}

function validateAppendOperator(key: string, entry: Record<string, unknown>): void {
  if (!Array.isArray(entry.append)) {
    throw invalidStateValue(key, 'append must be an array');
  }
  validateJsonValue(key, entry.append, new WeakSet());
}

function validateMergeOperator(key: string, entry: Record<string, unknown>): void {
  if (!isPlainObject(entry.merge)) {
    throw invalidStateValue(key, 'merge must be a non-null plain object');
  }
  validateJsonValue(key, entry.merge, new WeakSet());
}

function validateIncrementOperator(key: string, entry: Record<string, unknown>): void {
  validateIncrement(key, entry.increment);
}

function validateValueOperator(key: string, entry: Record<string, unknown>): void {
  if (entry.value === undefined) {
    throw invalidStateValue(key, 'value must not be undefined');
  }
  validateJsonValue(key, entry.value, new WeakSet());
}

/**
 * Operator validation table ordered from lowest to highest precedence
 * (`append` < `merge` < `increment` < `value`).
 */
const STATE_OPERATOR_VALIDATORS = {
  append: validateAppendOperator,
  merge: validateMergeOperator,
  increment: validateIncrementOperator,
  value: validateValueOperator,
} satisfies Record<string, TStateOperatorValidator>;

type TStateOperatorKey = keyof typeof STATE_OPERATOR_VALIDATORS;

const STATE_OPERATOR_PRECEDENCE = Object.keys(STATE_OPERATOR_VALIDATORS) as TStateOperatorKey[];
const STATE_OPERATOR_WINNER_ORDER = [...STATE_OPERATOR_PRECEDENCE].reverse();

function findWinningOperator(entry: Record<string, unknown>): TStateOperatorKey | undefined {
  return STATE_OPERATOR_WINNER_ORDER.find((operator) => Object.hasOwn(entry, operator));
}

/**
 * Validates state write values before they are sent to the server. Rejects
 * empty or non-object value maps, undefined entries, malformed winning
 * operator payloads, and non-JSON-serializable values. When an entry contains
 * multiple operator keys, only the highest-precedence operator is validated
 * (`append` < `merge` < `increment` < `value`); non-winning payloads and extra
 * keys are ignored, matching server semantics.
 */
export function validateStateValues(values: TStateValues): void {
  if (!isRecord(values)) {
    throw new OASMockValidationError({
      message: 'Invalid state values: expected a non-null object',
    });
  }

  const entries = Object.entries(values);
  if (entries.length === 0) {
    throw new OASMockValidationError({
      message: 'Invalid state values: at least one entry is required',
    });
  }

  for (const [key, entry] of entries) {
    if (entry === undefined) {
      throw invalidStateValue(key, 'value must not be undefined');
    }
    if (isRecord(entry)) {
      const operator = findWinningOperator(entry);
      if (operator !== undefined) {
        STATE_OPERATOR_VALIDATORS[operator](key, entry);
        continue;
      }
    }
    validateJsonValue(key, entry, new WeakSet());
  }
}
