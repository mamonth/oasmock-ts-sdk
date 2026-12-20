import { STREAM_CONTROL_TYPE } from '../../constants';
import type { IManageEnvelope } from '../../types';
import { isRecord } from '../guards';
import {
  extractEnvelopeChannel,
  resolveCanonicalEnvelopeType,
  resolveEnvelopeProtocol,
  resolveEnvelopeRequestContext,
  supportsEnvelopeRequestFilters,
} from './envelope-metadata';
import { type INormalizedStreamFilters, STREAM_FILTER_FIELD_SPECS } from './filter-normalize';
import { GlobMatcher } from './glob-matcher';
import {
  type INormalizedStreamRequestContext,
  type IStreamRequestContext,
  isNormalizedRequestContext,
  normalizeRequestContext,
} from './request-context-cache';
import { matchesTypePattern } from './type-pattern';

type ContextLookup = (requestId: string | undefined) => IStreamRequestContext | undefined;
type RequestFilterPredicate = (
  filters: INormalizedStreamFilters,
  context: INormalizedStreamRequestContext
) => boolean;

function matchesStringAny(filter: string[] | undefined, value: string | undefined): boolean {
  if (!filter || filter.length === 0 || !value) return true;
  return filter.includes(value);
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

function comparable(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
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

function matchesPathPrefixesFilter(
  filters: INormalizedStreamFilters,
  context: IStreamRequestContext
): boolean {
  if (!filters.pathPrefixes) return true;
  const { resolvedPath } = resolvePaths(context);
  return filters.pathPrefixes.some((prefix) => resolvedPath.startsWith(prefix));
}

function hasRequestFilters(filters: INormalizedStreamFilters): boolean {
  return REQUEST_FILTER_FIELDS.some((field) => filters[field] !== undefined);
}

function matchesRequestFilters(
  matcher: StreamFilterMatcher,
  filters: INormalizedStreamFilters,
  context: INormalizedStreamRequestContext | undefined
): boolean {
  if (!hasRequestFilters(filters) || !context) return true;
  return REQUEST_FILTER_FIELDS.every((field) => {
    const predicate = matcher.requestPredicate(field);
    return predicate ? predicate(filters, context) : true;
  });
}

const REQUEST_FILTER_FIELDS = STREAM_FILTER_FIELD_SPECS.filter(
  (spec) => spec.requestFilter === true
).map((spec) => spec.key);

/**
 * Stateful-per-instance stream matcher: owns a bounded glob regex cache and a
 * memoized normalized-context map so repeated predicates over the same request
 * context share parsed headers/query/form/JSON data.
 */
export class StreamFilterMatcher {
  private readonly glob: GlobMatcher;
  private readonly normalizedContexts = new WeakMap<
    IStreamRequestContext,
    INormalizedStreamRequestContext
  >();

  constructor(globMatcher: GlobMatcher = new GlobMatcher()) {
    this.glob = globMatcher;
  }

  private matchGlob(pattern: string, value: string): boolean {
    return this.glob.match(pattern, value);
  }

  private normalizeContext(context: IStreamRequestContext): INormalizedStreamRequestContext {
    if (isNormalizedRequestContext(context)) return context;
    const cached = this.normalizedContexts.get(context);
    if (cached) return cached;
    const normalized = normalizeRequestContext(context);
    this.normalizedContexts.set(context, normalized);
    return normalized;
  }

  requestPredicate(field: keyof INormalizedStreamFilters): RequestFilterPredicate | undefined {
    switch (field) {
      case 'methods':
        return (filters, context) => matchesMethodsFilter(filters, context);
      case 'paths':
        return (filters, context) => matchesExactPathsFilter(filters, context);
      case 'pathGlobs':
        return (filters, context) => this.matchesPathGlobsFilter(filters, context);
      case 'pathPrefixes':
        return (filters, context) => matchesPathPrefixesFilter(filters, context);
      case 'bodyFields':
        return (filters, context) => this.matchesBodyFieldsFilter(filters, context);
      case 'queryFields':
        return (filters, context) => this.matchesQueryFieldsFilter(filters, context);
      default:
        return undefined;
    }
  }

  matchesSubscribed(filters: INormalizedStreamFilters): boolean {
    if (!filters.types) return false;
    const match = (pattern: string, value: string) => this.matchGlob(pattern, value);
    return filters.types.some((pattern) =>
      matchesTypePattern(pattern, [STREAM_CONTROL_TYPE], match)
    );
  }

  matches(
    filters: INormalizedStreamFilters,
    envelope: IManageEnvelope,
    lookup: ContextLookup
  ): boolean {
    if (!this.matchesEnvelopeFilters(filters, envelope)) return false;

    const rawContext = resolveEnvelopeRequestContext(envelope, lookup);
    const context = rawContext ? this.normalizeContext(rawContext) : undefined;
    if (
      supportsEnvelopeRequestFilters(envelope) &&
      !matchesRequestFilters(this, filters, context)
    ) {
      return false;
    }
    if (!matchesStringAny(filters.protocols, resolveEnvelopeProtocol(envelope, context))) {
      return false;
    }
    return this.matchesResponseCodeFilter(filters, envelope);
  }

  private matchesEnvelopeFilters(
    filters: INormalizedStreamFilters,
    envelope: IManageEnvelope
  ): boolean {
    return (
      this.matchesTypeFilter(filters, envelope) &&
      this.matchesEventsFilter(filters, envelope) &&
      this.matchesChannelsFilter(filters, envelope)
    );
  }

  private matchesTypeFilter(filters: INormalizedStreamFilters, envelope: IManageEnvelope): boolean {
    if (!filters.types) return true;
    const canonical = resolveCanonicalEnvelopeType(envelope);
    const match = (pattern: string, value: string) => this.matchGlob(pattern, value);
    return filters.types.some((pattern) =>
      matchesTypePattern(pattern, [envelope.type, canonical], match)
    );
  }

  private matchesEventsFilter(
    filters: INormalizedStreamFilters,
    envelope: IManageEnvelope
  ): boolean {
    if (!filters.events || envelope.type !== 'event') return true;
    const name = envelope.event.name ?? '';
    return filters.events.some((pattern) => this.matchGlob(pattern, name));
  }

  private matchesChannelsFilter(
    filters: INormalizedStreamFilters,
    envelope: IManageEnvelope
  ): boolean {
    if (!filters.channels) return true;
    const channel = extractEnvelopeChannel(envelope);
    return !channel || filters.channels.some((pattern) => this.matchGlob(pattern, channel));
  }

  private matchesPathGlobsFilter(
    filters: INormalizedStreamFilters,
    context: IStreamRequestContext
  ): boolean {
    if (!filters.pathGlobs) return true;
    const { resolvedPath } = resolvePaths(context);
    return filters.pathGlobs.some((pattern) => this.matchGlob(pattern, resolvedPath));
  }

  private formFieldMatches(
    context: INormalizedStreamRequestContext,
    field: string,
    want: string
  ): boolean {
    const params = context.formParams;
    if (!params) return false;
    return params.getAll(field).some((value) => value === want);
  }

  private bodyFieldMatches(
    context: INormalizedStreamRequestContext,
    field: string,
    want: string
  ): boolean {
    const path = parseFieldPath(field);
    const literalKey = path.join('.');
    if (context.isFormContentType) {
      return this.formFieldMatches(context, literalKey, want);
    }

    const json = context.jsonBody;
    if (isRecord(json)) {
      const nested = readNestedField(json, path);
      if (nested.found) return comparable(nested.value) === want;
    }
    if (this.formFieldMatches(context, literalKey, want)) return true;
    if (context.bodyRecord && Object.hasOwn(context.bodyRecord, literalKey)) {
      return comparable(context.bodyRecord[literalKey]) === want;
    }
    return false;
  }

  private matchesBodyFieldsFilter(
    filters: INormalizedStreamFilters,
    context: INormalizedStreamRequestContext
  ): boolean {
    if (!filters.bodyFields) return true;
    return Object.entries(filters.bodyFields).every(([field, expected]) =>
      expected.some((want) => this.bodyFieldMatches(context, field, want))
    );
  }

  private matchesQueryFieldsFilter(
    filters: INormalizedStreamFilters,
    context: INormalizedStreamRequestContext
  ): boolean {
    if (!filters.queryFields) return true;
    const query = context.queryParams;
    return Object.entries(filters.queryFields).every(([field, expected]) => {
      const values = query.getAll(field);
      return values.some((value) => expected.includes(value));
    });
  }

  private matchesResponseCodeFilter(
    filters: INormalizedStreamFilters,
    envelope: IManageEnvelope
  ): boolean {
    if (!filters.responseCodes || envelope.type !== 'response') return true;
    const status = envelope.response.statusCode;
    return status === undefined || filters.responseCodes.includes(status);
  }
}

/**
 * Returns whether a normalized filter set subscribes to the `subscribed`
 * control frame. Omitted `types` never opts in; exact and glob type patterns
 * that match `subscribed` do.
 */
export function matchesSubscribedFilter(
  filters: INormalizedStreamFilters,
  matcher: StreamFilterMatcher = new StreamFilterMatcher()
): boolean {
  return matcher.matchesSubscribed(filters);
}

/**
 * Exact client-side filter matching mirroring the server filter semantics:
 * values within a filter are ORed, different filters are ANDed, and a filter
 * whose field is inapplicable to an envelope does not exclude it.
 */
export function matchesStreamFilters(
  filters: INormalizedStreamFilters,
  envelope: IManageEnvelope,
  lookup: ContextLookup,
  matcher: StreamFilterMatcher = new StreamFilterMatcher()
): boolean {
  return matcher.matches(filters, envelope, lookup);
}
