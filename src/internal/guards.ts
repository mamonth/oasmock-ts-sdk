import { OASMockValidationError } from '../errors';

/**
 * Checks whether a runtime value is a non-null, non-array object record.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Checks whether a runtime value is a plain object (Object prototype or null).
 */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * Asserts that a runtime value is a non-null, non-array object record.
 */
export function assertRecord<T extends object = Record<string, unknown>>(
  value: unknown,
  label: string
): T {
  if (!isRecord(value)) {
    throw new OASMockValidationError({ message: `${label} must be a non-null object` });
  }
  return value as T;
}

/**
 * Asserts that a runtime value is a non-empty string (surrounding whitespace
 * does not count as content), throwing the supplied validation message.
 */
export function assertRequiredString(value: unknown, message: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new OASMockValidationError({ message: message });
  }
  return value;
}

/**
 * Asserts that a runtime value is callable.
 */
export function assertCallable<T extends (...args: never[]) => unknown>(
  value: unknown,
  label: string
): T {
  if (typeof value !== 'function') {
    throw new OASMockValidationError({ message: `${label} must be a function` });
  }
  return value as T;
}

/**
 * Asserts that an optional runtime value is callable when defined.
 */
export function assertOptionalCallable<T extends (...args: never[]) => unknown>(
  value: unknown,
  label: string
): T | undefined {
  return value === undefined ? undefined : assertCallable<T>(value, label);
}

/**
 * Asserts that a record contains only allowed own enumerable keys. Unknown keys
 * (including keys with `undefined` values) are rejected with the allowed set
 * listed in the error.
 */
export function assertKnownKeys(
  record: Record<string, unknown>,
  allowed: readonly string[],
  label: string
): void {
  const allowedKeys = new Set(allowed);
  for (const key of Object.keys(record)) {
    if (!allowedKeys.has(key)) {
      throw new OASMockValidationError({
        message: `Unknown ${label}: "${key}". Allowed keys: ${allowed.join(', ')}`,
      });
    }
  }
}

/**
 * Asserts that a runtime object exposes every named method as a callable.
 */
export function assertRequiredCallableMethods(
  value: unknown,
  label: string,
  methods: readonly string[]
): Record<string, unknown> {
  const record = assertRecord(value, label);
  for (const method of methods) {
    if (typeof record[method] !== 'function') {
      throw new OASMockValidationError({
        message: `${label} must expose callable "${method}"`,
      });
    }
  }
  return record;
}
