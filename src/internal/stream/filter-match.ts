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

function matchesAnyValue(patterns: string[], value: string, glob: boolean): boolean {
  return patterns.some((pattern) => (glob ? matchGlob(pattern, value) : pattern === value));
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

function readNestedField(body: Record<string, unknown>, segments: string[]): unknown {
  let current: unknown = body;
  for (const segment of segments) {
    if (!current || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

function bodyFieldValue(body: unknown, rawBody: string | undefined, field: string): unknown {
  const path = parseFieldPath(field);
  if (isRecord(body)) {
    const nested = readNestedField(body, path);
    if (nested !== undefined) return nested;
  }

  const literalKey = path.join('.');
  const candidate = typeof body === 'string' ? body : rawBody;
  if (typeof candidate === 'string' && candidate.length > 0) {
    const params = new URLSearchParams(candidate);
    if (params.has(literalKey)) return params.get(literalKey) ?? undefined;
  }
  if (isRecord(body)) {
    return body[literalKey];
  }
  return undefined;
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

function matchesRequestFilters(
  filters: INormalizedStreamFilters,
  context: IStreamRequestContext | undefined
): boolean {
  const hasRequestFilters = Boolean(
    filters.methods ||
      filters.paths ||
      filters.pathGlobs ||
      filters.pathPrefixes ||
      filters.bodyFields ||
      filters.queryFields
  );
  if (!hasRequestFilters) return true;
  if (!context) return true;

  if (filters.methods && !matchesAnyValue(filters.methods, context.method ?? '', false)) {
    return false;
  }

  const path = context.path ?? '';
  const resolvedPath = context.resolvedPath ?? path;

  if (
    filters.paths &&
    !(
      matchesAnyValue(filters.paths, path, false) ||
      matchesAnyValue(filters.paths, resolvedPath, false)
    )
  ) {
    return false;
  }
  if (filters.pathGlobs && !matchesAnyValue(filters.pathGlobs, resolvedPath, true)) {
    return false;
  }
  if (
    filters.pathPrefixes &&
    !filters.pathPrefixes.some((prefix) => resolvedPath.startsWith(prefix))
  ) {
    return false;
  }

  if (filters.bodyFields) {
    for (const [field, expected] of Object.entries(filters.bodyFields)) {
      const actual = bodyFieldValue(context.body, context.rawBody, field);
      if (actual === undefined) return false;
      const actualString = comparable(actual);
      if (!expected.some((value) => value === actualString)) return false;
    }
  }

  if (filters.queryFields) {
    const query = new URLSearchParams(context.query ?? '');
    for (const [field, expected] of Object.entries(filters.queryFields)) {
      const values = query.getAll(field);
      if (values.length === 0) return false;
      if (!values.some((value) => expected.includes(value))) return false;
    }
  }

  return true;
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
  if (filters.types) {
    const canonical = resolveCanonicalEnvelopeType(envelope);
    const matched = filters.types.some(
      (pattern) =>
        pattern === envelope.type ||
        pattern === canonical ||
        matchGlob(pattern, envelope.type) ||
        matchGlob(pattern, canonical)
    );
    if (!matched) return false;
  }

  if (filters.events && envelope.type === 'event') {
    const name = envelope.event.name ?? '';
    if (!matchesAnyValue(filters.events, name, true)) return false;
  }

  if (filters.channels) {
    const channel = extractEnvelopeChannel(envelope);
    if (channel !== undefined && !matchesAnyValue(filters.channels, channel, true)) {
      return false;
    }
  }

  const context = resolveEnvelopeRequestContext(envelope, lookup);
  if (supportsEnvelopeRequestFilters(envelope) && !matchesRequestFilters(filters, context)) {
    return false;
  }

  if (filters.protocols) {
    const protocol = resolveEnvelopeProtocol(envelope, context);
    if (protocol !== undefined && !filters.protocols.includes(protocol)) return false;
  }

  if (filters.responseCodes && envelope.type === 'response') {
    const status = envelope.response.statusCode;
    if (status !== undefined && !filters.responseCodes.includes(status)) return false;
  }

  return true;
}
