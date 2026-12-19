import { STREAM_CONTROL_TYPE } from '../../constants';
import type { IManageEnvelope } from '../../types';
import {
  extractEnvelopeChannel,
  resolveCanonicalEnvelopeType,
  resolveEnvelopeProtocol,
  resolveEnvelopeRequestContext,
  supportsEnvelopeRequestFilters,
} from './envelope-metadata';
import { type INormalizedStreamFilters, matchGlob } from './filter-normalize';
import type { IStreamRequestContext } from './request-context-cache';

type ContextLookup = (requestId: string | undefined) => IStreamRequestContext | undefined;
type RequestFilterPredicate = (
  filters: INormalizedStreamFilters,
  context: IStreamRequestContext
) => boolean;
type EnvelopeFilterPredicate = (
  filters: INormalizedStreamFilters,
  envelope: IManageEnvelope
) => boolean;

function matchesAnyValue(patterns: string[], value: string, glob: boolean): boolean {
  return patterns.some((pattern) => (glob ? matchGlob(pattern, value) : pattern === value));
}

function matchesStringAny(filter: string[] | undefined, value: string | undefined): boolean {
  if (!filter || filter.length === 0 || !value) return true;
  return filter.includes(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseFieldPath(field: string): string[] {
  const segments: string[] = [];
  let current = '';
  for (let index = 0; index < field.length; index += 1) {
    const char = field[index];
    if (char === '\\' && field[index + 1] === '.') {
      current += '.';
      index += 1;
    } else if (char === '.') {
      segments.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  segments.push(current);
  return segments;
}

function readNestedField(
  body: Record<string, unknown>,
  segments: string[]
): { found: boolean; value: unknown } {
  let current: unknown = body;
  for (const segment of segments) {
    if (!isRecord(current) || !Object.hasOwn(current, segment)) {
      return { found: false, value: undefined };
    }
    current = current[segment];
  }
  return { found: true, value: current };
}

function readHeader(headers: Record<string, string | string[]> | undefined, name: string): string {
  if (!headers) return '';
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== wanted) continue;
    return Array.isArray(value) ? (value[0] ?? '') : value;
  }
  return '';
}

function isFormContentType(context: IStreamRequestContext): boolean {
  const contentType = context.contentType ?? readHeader(context.headers, 'content-type');
  return contentType.toLowerCase().includes('application/x-www-form-urlencoded');
}

function rawBodyText(context: IStreamRequestContext): string | undefined {
  if (typeof context.rawBody === 'string' && context.rawBody.length > 0) return context.rawBody;
  if (typeof context.body === 'string' && context.body.length > 0) return context.body;
  return undefined;
}

function parseJsonBody(context: IStreamRequestContext): unknown {
  if (isRecord(context.body)) return context.body;
  const raw = rawBodyText(context);
  if (raw === undefined) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function formFieldMatches(raw: string | undefined, field: string, want: string): boolean {
  if (!raw) return false;
  return new URLSearchParams(raw).getAll(field).some((value) => value === want);
}

function comparable(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function bodyFieldMatches(context: IStreamRequestContext, field: string, want: string): boolean {
  const path = parseFieldPath(field);
  const literalKey = path.join('.');
  if (isFormContentType(context)) {
    return formFieldMatches(rawBodyText(context), literalKey, want);
  }

  const json = parseJsonBody(context);
  if (isRecord(json)) {
    const nested = readNestedField(json, path);
    if (nested.found) return comparable(nested.value) === want;
  }
  if (formFieldMatches(rawBodyText(context), literalKey, want)) return true;
  if (isRecord(context.body) && Object.hasOwn(context.body, literalKey)) {
    return comparable(context.body[literalKey]) === want;
  }
  return false;
}

function resolvePaths(context: IStreamRequestContext): { path: string; resolvedPath: string } {
  const path = context.path ?? '';
  return { path, resolvedPath: context.resolvedPath || path };
}

function matchesMethodsFilter(
  filters: INormalizedStreamFilters,
  context: IStreamRequestContext
): boolean {
  return matchesStringAny(filters.methods, context.method);
}

function matchesExactPathsFilter(
  filters: INormalizedStreamFilters,
  context: IStreamRequestContext
): boolean {
  const paths = filters.paths;
  if (!paths) return true;
  const { path, resolvedPath } = resolvePaths(context);
  return paths.includes(path) || paths.includes(resolvedPath);
}

function matchesPathGlobsFilter(
  filters: INormalizedStreamFilters,
  context: IStreamRequestContext
): boolean {
  if (!filters.pathGlobs) return true;
  const { resolvedPath } = resolvePaths(context);
  return matchesAnyValue(filters.pathGlobs, resolvedPath, true);
}

function matchesPathPrefixesFilter(
  filters: INormalizedStreamFilters,
  context: IStreamRequestContext
): boolean {
  if (!filters.pathPrefixes) return true;
  const { resolvedPath } = resolvePaths(context);
  return filters.pathPrefixes.some((prefix) => resolvedPath.startsWith(prefix));
}

function matchesBodyFieldsFilter(
  filters: INormalizedStreamFilters,
  context: IStreamRequestContext
): boolean {
  if (!filters.bodyFields) return true;
  return Object.entries(filters.bodyFields).every(([field, expected]) =>
    expected.some((want) => bodyFieldMatches(context, field, want))
  );
}

function matchesQueryFieldsFilter(
  filters: INormalizedStreamFilters,
  context: IStreamRequestContext
): boolean {
  if (!filters.queryFields) return true;
  const query = new URLSearchParams(context.query ?? '');
  return Object.entries(filters.queryFields).every(([field, expected]) => {
    const values = query.getAll(field);
    return values.some((value) => expected.includes(value));
  });
}

const REQUEST_FILTER_SPECS: ReadonlyArray<{
  fields: ReadonlyArray<keyof INormalizedStreamFilters>;
  matches: RequestFilterPredicate;
}> = [
  { fields: ['methods'], matches: matchesMethodsFilter },
  { fields: ['paths'], matches: matchesExactPathsFilter },
  { fields: ['pathGlobs'], matches: matchesPathGlobsFilter },
  { fields: ['pathPrefixes'], matches: matchesPathPrefixesFilter },
  { fields: ['bodyFields'], matches: matchesBodyFieldsFilter },
  { fields: ['queryFields'], matches: matchesQueryFieldsFilter },
];

function hasRequestFilters(filters: INormalizedStreamFilters): boolean {
  return REQUEST_FILTER_SPECS.some((spec) =>
    spec.fields.some((field) => filters[field] !== undefined)
  );
}

function matchesRequestFilters(
  filters: INormalizedStreamFilters,
  context: IStreamRequestContext | undefined
): boolean {
  if (!hasRequestFilters(filters) || !context) return true;
  return REQUEST_FILTER_SPECS.every((spec) => spec.matches(filters, context));
}

function matchesTypeFilter(filters: INormalizedStreamFilters, envelope: IManageEnvelope): boolean {
  if (!filters.types) return true;
  const canonical = resolveCanonicalEnvelopeType(envelope);
  return filters.types.some(
    (pattern) =>
      pattern === envelope.type ||
      pattern === canonical ||
      matchGlob(pattern, envelope.type) ||
      matchGlob(pattern, canonical)
  );
}

function matchesEventsFilter(
  filters: INormalizedStreamFilters,
  envelope: IManageEnvelope
): boolean {
  if (!filters.events || envelope.type !== 'event') return true;
  return matchesAnyValue(filters.events, envelope.event.name ?? '', true);
}

function matchesChannelsFilter(
  filters: INormalizedStreamFilters,
  envelope: IManageEnvelope
): boolean {
  if (!filters.channels) return true;
  const channel = extractEnvelopeChannel(envelope);
  return !channel || matchesAnyValue(filters.channels, channel, true);
}

const ENVELOPE_FILTER_SPECS: readonly EnvelopeFilterPredicate[] = [
  matchesTypeFilter,
  matchesEventsFilter,
  matchesChannelsFilter,
];

function matchesProtocolFilter(
  filters: INormalizedStreamFilters,
  protocol: string | undefined
): boolean {
  return matchesStringAny(filters.protocols, protocol);
}

function matchesResponseCodeFilter(
  filters: INormalizedStreamFilters,
  envelope: IManageEnvelope
): boolean {
  if (!filters.responseCodes || envelope.type !== 'response') return true;
  const status = envelope.response.statusCode;
  return status === undefined || filters.responseCodes.includes(status);
}

/**
 * Returns whether a normalized filter set subscribes to the `subscribed`
 * control frame. Omitted `types` never opts in; exact and glob type patterns
 * that match `subscribed` do.
 */
export function matchesSubscribedFilter(filters: INormalizedStreamFilters): boolean {
  if (!filters.types) return false;
  return filters.types.some(
    (pattern) => pattern === STREAM_CONTROL_TYPE || matchGlob(pattern, STREAM_CONTROL_TYPE)
  );
}

/**
 * Exact client-side filter matching mirroring the server filter semantics:
 * values within a filter are ORed, different filters are ANDed, and a filter
 * whose field is inapplicable to an envelope does not exclude it.
 */
export function matchesStreamFilters(
  filters: INormalizedStreamFilters,
  envelope: IManageEnvelope,
  lookup: ContextLookup
): boolean {
  if (!ENVELOPE_FILTER_SPECS.every((matches) => matches(filters, envelope))) return false;

  const context = resolveEnvelopeRequestContext(envelope, lookup);
  if (supportsEnvelopeRequestFilters(envelope) && !matchesRequestFilters(filters, context)) {
    return false;
  }
  if (!matchesProtocolFilter(filters, resolveEnvelopeProtocol(envelope, context))) return false;
  return matchesResponseCodeFilter(filters, envelope);
}
