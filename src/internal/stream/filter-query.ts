import {
  expandQueryTypePattern,
  REQUEST_ACCEPTED_TYPE,
  REQUEST_CAPTURE_TYPE,
  REQUEST_CONTEXT_CAPTURE_TARGETS,
} from './envelope-metadata';
import { type INormalizedStreamFilters, matchGlob } from './filter-normalize';

interface IQueryParamSpec {
  readonly name: string;
  readonly values: (filters: INormalizedStreamFilters) => string[] | undefined;
}

function includesWildcard(values: string[]): boolean {
  return values.includes('*');
}

function nonEmpty(values: string[] | undefined): string[] | undefined {
  return values && values.length > 0 ? values : undefined;
}

function couldMatchEvent(filters: INormalizedStreamFilters): boolean {
  if (!filters.types) return true;
  return filters.types.some((pattern) => pattern === '*' || matchGlob(pattern, 'event'));
}

function couldMatchEnvelopeType(
  filters: INormalizedStreamFilters,
  type: string,
  action: string
): boolean {
  if (!filters.types) return true;
  return filters.types.some(
    (pattern) =>
      pattern === '*' || matchGlob(pattern, type) || matchGlob(pattern, `${type}.${action}`)
  );
}

function needsRequestContext(filters: INormalizedStreamFilters): boolean {
  return REQUEST_CONTEXT_CAPTURE_TARGETS.some(({ type, action }) =>
    couldMatchEnvelopeType(filters, type, action)
  );
}

function coversRequestEnvelopes(types: string[]): boolean {
  return types.some(
    (type) => type === REQUEST_CAPTURE_TYPE || matchGlob(type, REQUEST_ACCEPTED_TYPE)
  );
}

function onlyControlTypes(filters: INormalizedStreamFilters): boolean {
  return filters.types?.every((type) => type === 'subscribed') ?? false;
}

function projectEvents(filters: INormalizedStreamFilters): string[] | undefined {
  const events = nonEmpty(filters.events ?? []);
  if (!couldMatchEvent(filters) || !events || includesWildcard(events)) return undefined;
  return events;
}

function projectTypes(filters: INormalizedStreamFilters): string[] | undefined {
  const rawTypes = nonEmpty(filters.types ?? []);
  if (!rawTypes) return undefined;
  const types = rawTypes.filter((type) => type !== 'subscribed').map(expandQueryTypePattern);
  if (types.length === 0 || includesWildcard(types)) return undefined;
  // Response/example filters are matched against correlated request context,
  // so keep request envelopes flowing even when no handler subscribes to them.
  if (needsRequestContext(filters) && !coversRequestEnvelopes(types)) {
    types.push(REQUEST_CAPTURE_TYPE);
  }
  return types;
}

function projectChannels(filters: INormalizedStreamFilters): string[] | undefined {
  const channels = nonEmpty(filters.channels ?? []);
  return channels && !includesWildcard(channels) ? channels : undefined;
}

const QUERY_PARAM_SPECS: readonly IQueryParamSpec[] = [
  { name: 'events', values: projectEvents },
  { name: 'types', values: projectTypes },
  { name: 'channels', values: projectChannels },
  { name: 'methods', values: (filters) => nonEmpty(filters.methods ?? []) },
  { name: 'paths', values: (filters) => nonEmpty(filters.paths ?? []) },
  { name: 'path_globs', values: (filters) => nonEmpty(filters.pathGlobs ?? []) },
  { name: 'path_prefixes', values: (filters) => nonEmpty(filters.pathPrefixes ?? []) },
  { name: 'protocols', values: (filters) => nonEmpty(filters.protocols ?? []) },
  {
    name: 'response_codes',
    values: (filters) => filters.responseCodes?.map(String),
  },
];

const FIELD_MAP_PARAM_SPECS: ReadonlyArray<{
  prefix: string;
  pick: (filters: INormalizedStreamFilters) => Record<string, string[]> | undefined;
}> = [
  { prefix: 'body', pick: (filters) => filters.bodyFields },
  { prefix: 'query', pick: (filters) => filters.queryFields },
];

interface QueryEntry {
  name: string;
  values: string[];
}

function buildFieldMapEntries(filters: INormalizedStreamFilters): QueryEntry[] {
  return FIELD_MAP_PARAM_SPECS.flatMap(({ prefix, pick }) =>
    Object.entries(pick(filters) ?? {}).flatMap(([field, values]) =>
      values.length > 0 ? [{ name: `${prefix}.${field}`, values }] : []
    )
  );
}

function buildQueryEntries(filters: INormalizedStreamFilters): QueryEntry[] {
  const paramEntries = QUERY_PARAM_SPECS.flatMap(({ name, values }) => {
    const resolved = values(filters);
    return resolved && resolved.length > 0 ? [{ name, values: resolved }] : [];
  });
  return [...paramEntries, ...buildFieldMapEntries(filters)];
}

/**
 * Builds the connect-time query string for one normalized filter set.
 */
export function buildStreamQuery(filters: INormalizedStreamFilters): string | undefined {
  if (onlyControlTypes(filters)) {
    return 'types=subscribed';
  }
  const entries = buildQueryEntries(filters);
  if (entries.length === 0) return undefined;

  return entries
    .map(
      ({ name, values }) =>
        `${encodeURIComponent(name)}=${values.map((value) => encodeURIComponent(value)).join(',')}`
    )
    .join('&');
}
