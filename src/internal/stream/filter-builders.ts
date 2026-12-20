import { OASMockValidationError } from '../../errors';
import type { IStreamFilters } from '../../types';
import { STREAM_SELECTOR_TYPE_SET, STREAM_SELECTOR_TYPES } from './envelope-metadata';

function toStringList(value: string | readonly string[] | undefined): string[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? [...value] : [value as string];
}

function mergeList(value: string | readonly string[] | undefined, extra: string): string[] {
  return [...new Set([...toStringList(value), extra])];
}

function assertValidEventSelector(event: unknown): asserts event is string {
  if (typeof event !== 'string') {
    throw new OASMockValidationError('Invalid event selector: expected a string');
  }
}

function assertValidTypeSelector(kind: unknown): asserts kind is string {
  if (typeof kind !== 'string' || kind.trim().length === 0 || !STREAM_SELECTOR_TYPE_SET.has(kind)) {
    throw new OASMockValidationError(
      `Invalid type selector: ${String(kind)}. Must be one of: ${STREAM_SELECTOR_TYPES.join(', ')}`
    );
  }
}

/**
 * Builds an event-name filter, merging `options.events` with the event name
 * and pinning `types` to `['event']`. An empty event name is preserved as the
 * wildcard selector for backward compatibility.
 */
export function buildEventFilters(
  event: string,
  options?: Omit<IStreamFilters, 'types'>
): IStreamFilters {
  assertValidEventSelector(event);
  return {
    ...options,
    events: mergeList(options?.events, event),
    types: ['event'],
  };
}

/**
 * Builds a type selector filter, pinning `types` to `[kind]` while keeping
 * the remaining caller-supplied filter options. Rejects empty, whitespace-only,
 * non-string, or unknown kinds with `OASMockValidationError`.
 */
export function buildTypeFilters(
  kind: string,
  options?: Omit<IStreamFilters, 'types'>
): IStreamFilters {
  assertValidTypeSelector(kind);
  return {
    ...options,
    types: [kind],
  };
}
