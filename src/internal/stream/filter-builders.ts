import type { IStreamFilters } from '../../types';

function toStringList(value: string | readonly string[] | undefined): string[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? [...value] : [value as string];
}

function mergeList(value: string | readonly string[] | undefined, extra: string): string[] {
  return [...new Set([...toStringList(value), extra])];
}

/**
 * Builds an event-name filter, merging `options.events` with the event name
 * and pinning `types` to `['event']`.
 */
export function buildEventFilters(
  event: string,
  options?: Omit<IStreamFilters, 'types'>
): IStreamFilters {
  return {
    ...options,
    events: mergeList(options?.events, event),
    types: ['event'],
  };
}

/**
 * Builds a type selector filter, pinning `types` to `[kind]` while keeping
 * the remaining caller-supplied filter options.
 */
export function buildTypeFilters(
  kind: string,
  options?: Omit<IStreamFilters, 'types'>
): IStreamFilters {
  return {
    ...options,
    types: [kind],
  };
}
