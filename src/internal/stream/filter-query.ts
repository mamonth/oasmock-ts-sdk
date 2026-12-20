import {
  expandQueryTypePattern,
  REQUEST_ACCEPTED_TYPE,
  REQUEST_CAPTURE_TYPE,
  REQUEST_CONTEXT_CAPTURE_TARGETS,
} from './envelope-metadata';
import {
  type INormalizedStreamFilters,
  STREAM_FILTER_FIELD_SPECS,
  type TStreamFilterQuerySpec,
} from './filter-normalize';
import { couldMatchTypeFilters, matchesTypePattern } from './type-pattern';

interface QueryEntry {
  name: string;
  values: string[];
}

function nonEmpty(values: string[] | undefined): string[] | undefined {
  return values && values.length > 0 ? values : undefined;
}

function includesWildcard(values: string[]): boolean {
  return values.includes('*');
}

function couldMatchEvent(filters: INormalizedStreamFilters): boolean {
  return couldMatchTypeFilters(filters.types, ['event']);
}

function couldMatchEnvelopeType(
  filters: INormalizedStreamFilters,
  type: string,
  action: string
): boolean {
  return couldMatchTypeFilters(filters.types, [type, `${type}.${action}`]);
}

function needsRequestContext(filters: INormalizedStreamFilters): boolean {
  return REQUEST_CONTEXT_CAPTURE_TARGETS.some(({ type, action }) =>
    couldMatchEnvelopeType(filters, type, action)
  );
}

function coversRequestEnvelopes(types: string[]): boolean {
  return types.some(
    (type) => type === REQUEST_CAPTURE_TYPE || matchesTypePattern(type, [REQUEST_ACCEPTED_TYPE])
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

const SPECIAL_PROJECTORS: Partial<
  Record<
    keyof INormalizedStreamFilters,
    (filters: INormalizedStreamFilters) => string[] | undefined
  >
> = {
  events: projectEvents,
  types: projectTypes,
  channels: projectChannels,
};

function projectParamField(
  filters: INormalizedStreamFilters,
  spec: { readonly key: keyof INormalizedStreamFilters; readonly query: TStreamFilterQuerySpec }
): string[] | undefined {
  const special = SPECIAL_PROJECTORS[spec.key];
  if (special) return special(filters);

  if (spec.query.kind === 'number-param') {
    const values = filters[spec.key] as number[] | undefined;
    return nonEmpty((values ?? []).map(String));
  }
  return nonEmpty(filters[spec.key] as string[] | undefined);
}

function buildFieldMapEntries(
  prefix: string,
  fields: Record<string, string[]> | undefined
): QueryEntry[] {
  return Object.entries(fields ?? {}).flatMap(([field, values]) =>
    values.length > 0 ? [{ name: `${prefix}.${field}`, values }] : []
  );
}

function buildQueryEntries(filters: INormalizedStreamFilters): QueryEntry[] {
  const entries: QueryEntry[] = [];
  for (const spec of STREAM_FILTER_FIELD_SPECS) {
    if (spec.query.kind === 'field-map') {
      const fields = filters[spec.key] as Record<string, string[]> | undefined;
      entries.push(...buildFieldMapEntries(spec.query.prefix, fields));
      continue;
    }

    const values = projectParamField(filters, spec);
    if (values && values.length > 0) {
      entries.push({ name: spec.query.name, values });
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
    .map(
      ({ name, values }) =>
        `${encodeURIComponent(name)}=${values.map((value) => encodeURIComponent(value)).join(',')}`
    )
    .join('&');
}
