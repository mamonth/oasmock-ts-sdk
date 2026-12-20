import { OASMockValidationError } from '../errors';
import { assertRecord } from './guards';

/**
 * Normalizes one header value to its wire string form. Arrays are joined with
 * ', '; non-string entries are rejected.
 */
export function normalizeHeaderValue(key: string, value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && value.every((item) => typeof item === 'string')) {
    return value.join(', ');
  }
  throw new OASMockValidationError({
    message: `Invalid header value for "${key}": expected a string or an array of strings`,
  });
}

/**
 * Validates that headers are a record of string (or string array) values.
 */
export function assertHeaderRecord(headers: unknown, label = 'Headers'): Record<string, unknown> {
  const record = assertRecord(headers, label);
  for (const [key, value] of Object.entries(record)) {
    normalizeHeaderValue(key, value);
  }
  return record;
}

/**
 * Validates and normalizes a required header record into wire-ready strings.
 */
export function normalizeRequiredHeaders(
  headers: unknown,
  label = 'Headers'
): Record<string, string> {
  const record = assertHeaderRecord(headers, label);
  return Object.fromEntries(
    Object.entries(record).map(([key, value]) => [key, normalizeHeaderValue(key, value)])
  );
}

/**
 * Normalizes optional response headers into a single string value per header,
 * joining multi-value headers with ', ' while preserving key order.
 */
export function normalizeHeaders(
  headers: unknown,
  label = 'Response headers'
): Record<string, string> | undefined {
  if (headers === undefined) return undefined;
  return normalizeRequiredHeaders(headers, label);
}
