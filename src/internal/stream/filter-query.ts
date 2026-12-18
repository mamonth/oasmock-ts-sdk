import {
  expandQueryTypePattern,
  REQUEST_CAPTURE_TYPE,
  REQUEST_CONTEXT_CAPTURE_TARGETS,
} from './envelope-metadata';
import { type INormalizedStreamFilters, matchGlob } from './filter-normalize';

function includesWildcard(values: string[] | undefined): boolean {
  return values?.includes('*') ?? false;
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
    (type) =>
      type === REQUEST_CAPTURE_TYPE ||
      (matchGlob(type, 'request') && matchGlob(type, 'request.accepted'))
  );
}

function onlyControlTypes(filters: INormalizedStreamFilters): boolean {
  return filters.types?.every((type) => type === 'subscribed') ?? false;
}

interface QueryEntry {
  name: string;
  values: string[];
}

function buildQueryEntries(filters: INormalizedStreamFilters): QueryEntry[] {
  const entries: QueryEntry[] = [];

  const events = filters.events;
  if (couldMatchEvent(filters) && events && events.length > 0 && !includesWildcard(events)) {
    entries.push({ name: 'events', values: events });
  }

  const rawTypes = filters.types ?? [];
  if (rawTypes.length > 0) {
    const types = rawTypes.filter((type) => type !== 'subscribed').map(expandQueryTypePattern);
    if (types.length > 0 && !includesWildcard(types)) {
      // Response/example filters are matched against correlated request context,
      // so keep request envelopes flowing even when no handler subscribes to them.
      if (needsRequestContext(filters) && !coversRequestEnvelopes(types)) {
        types.push(REQUEST_CAPTURE_TYPE);
      }
      entries.push({ name: 'types', values: types });
    }
  }

  const channels = filters.channels;
  if (channels && channels.length > 0 && !includesWildcard(channels)) {
    entries.push({ name: 'channels', values: channels });
  }

  const listParams: Array<{
    name: string;
    pick: (f: INormalizedStreamFilters) => string[] | undefined;
  }> = [
    { name: 'methods', pick: (f) => f.methods },
    { name: 'paths', pick: (f) => f.paths },
    { name: 'path_globs', pick: (f) => f.pathGlobs },
    { name: 'path_prefixes', pick: (f) => f.pathPrefixes },
    { name: 'protocols', pick: (f) => f.protocols },
  ];
  for (const param of listParams) {
    const values = param.pick(filters);
    if (values && values.length > 0) {
      entries.push({ name: param.name, values });
    }
  }

  const responseCodes = filters.responseCodes;
  if (responseCodes && responseCodes.length > 0) {
    entries.push({
      name: 'response_codes',
      values: responseCodes.map(String),
    });
  }

  for (const [prefix, pick] of [
    ['body', (f: INormalizedStreamFilters) => f.bodyFields],
    ['query', (f: INormalizedStreamFilters) => f.queryFields],
  ] as const) {
    const fields = pick(filters);
    for (const field of Object.keys(fields ?? {})) {
      const values = fields?.[field];
      if (values && values.length > 0) {
        entries.push({ name: `${prefix}.${field}`, values });
      }
    }
  }

  return entries;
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
    .map(({ name, values }) => {
      const encodedName = encodeURIComponent(name);
      const encodedValues = values.map((value) => encodeURIComponent(value)).join(',');
      return `${encodedName}=${encodedValues}`;
    })
    .join('&');
}
