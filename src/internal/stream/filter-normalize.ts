import { VALID_PROTOCOL_SET, VALID_PROTOCOLS } from '../../constants';
import { OASMockValidationError } from '../../errors';
import type { IStreamFilters } from '../../types';

export interface INormalizedStreamFilters {
  events?: string[];
  channels?: string[];
  types?: string[];
  methods?: string[];
  paths?: string[];
  pathGlobs?: string[];
  pathPrefixes?: string[];
  protocols?: string[];
  responseCodes?: number[];
  bodyFields?: Record<string, string[]>;
  queryFields?: Record<string, string[]>;
}

const STRING_FILTER_FIELDS = [
  'events',
  'channels',
  'types',
  'methods',
  'paths',
  'pathGlobs',
  'pathPrefixes',
  'protocols',
] as const;

const FIELD_MAP_FILTERS = ['bodyFields', 'queryFields'] as const;

const TRIMMED_STRING_FILTER_FIELDS = [
  'types',
  'methods',
  'paths',
  'pathGlobs',
  'pathPrefixes',
  'protocols',
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function nonEmpty<T>(values: T[]): T[] | undefined {
  return values.length > 0 ? values : undefined;
}

function invalidFilter(field: string, expected: string): never {
  throw new OASMockValidationError(`Invalid ${field} filter: expected ${expected}`);
}

function toInputList(value: unknown, field: string): string[] | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'string') return [value];
  if (!Array.isArray(value)) invalidFilter(field, 'a string or string array');
  const list: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') invalidFilter(field, 'string entries');
    list.push(item);
  }
  return nonEmpty(list);
}

function normalizeEvents(value: unknown): string[] | undefined {
  const list = toInputList(value, 'events');
  return list?.map((entry) => (entry === '' ? '*' : entry));
}

function normalizeChannels(value: unknown): string[] | undefined {
  const list = toInputList(value, 'channels');
  return list ? nonEmpty(list.filter((entry) => entry !== '')) : undefined;
}

function normalizeTrimmedList(value: unknown, field: string): string[] | undefined {
  const list = toInputList(value, field);
  if (!list) return undefined;
  return nonEmpty(list.map((entry) => entry.trim()).filter((entry) => entry.length > 0));
}

function normalizeResponseCodes(value: unknown): number[] | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'number') return [value];
  if (!Array.isArray(value)) invalidFilter('responseCodes', 'a number or number array');
  const list: number[] = [];
  for (const item of value) {
    if (typeof item !== 'number') invalidFilter('responseCodes', 'number entries');
    list.push(item);
  }
  return nonEmpty(list);
}

function normalizeFieldValues(value: unknown, field: string): string[] | undefined {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? [trimmed] : undefined;
  }
  if (!Array.isArray(value)) invalidFilter(field, 'string or string array values');
  const normalized: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') invalidFilter(field, 'string or string array values');
    const trimmed = item.trim();
    if (trimmed.length > 0) normalized.push(trimmed);
  }
  return nonEmpty(normalized);
}

function normalizeFieldMap(value: unknown, field: string): Record<string, string[]> | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) invalidFilter(field, 'an object of string or string array values');
  const entries: Array<[string, string[]]> = [];
  for (const [key, fieldValue] of Object.entries(value)) {
    const values = normalizeFieldValues(fieldValue, field);
    if (values) entries.push([key, values]);
  }
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

/**
 * Normalizes a user filter object into array/map form, mirroring the server's
 * query parser: plural fields and field-map values trim whitespace and drop
 * empty entries; events keep their raw values with '' mapped to the '*' glob.
 */
export function normalizeStreamFilters(filters: IStreamFilters): INormalizedStreamFilters {
  if (!isRecord(filters)) {
    throw new OASMockValidationError('Stream filters must be an object');
  }
  const source = filters as unknown as Record<string, unknown>;
  const trimmedFields = Object.fromEntries(
    TRIMMED_STRING_FILTER_FIELDS.map((field) => [field, normalizeTrimmedList(source[field], field)])
  );
  const normalized: INormalizedStreamFilters = {
    events: normalizeEvents(source.events),
    channels: normalizeChannels(source.channels),
    types: trimmedFields.types,
    methods: trimmedFields.methods,
    paths: trimmedFields.paths,
    pathGlobs: trimmedFields.pathGlobs,
    pathPrefixes: trimmedFields.pathPrefixes,
    protocols: trimmedFields.protocols,
    responseCodes: normalizeResponseCodes(source.responseCodes),
    bodyFields: normalizeFieldMap(source.bodyFields, 'bodyFields'),
    queryFields: normalizeFieldMap(source.queryFields, 'queryFields'),
  };

  return Object.fromEntries(
    Object.entries(normalized).filter(([, value]) => value !== undefined)
  ) as INormalizedStreamFilters;
}

function validateStringFilterFields(raw: Record<string, unknown>): void {
  for (const field of STRING_FILTER_FIELDS) {
    const value = raw[field];
    if (value === undefined) continue;
    if (!isStringArray(value)) invalidFilter(field, 'a string array');
  }
}

function validateFieldMapFilters(raw: Record<string, unknown>): void {
  for (const field of FIELD_MAP_FILTERS) {
    const value = raw[field];
    if (value === undefined) continue;
    if (!isRecord(value)) invalidFilter(field, 'an object of string or string array values');
    for (const entryValue of Object.values(value)) {
      if (typeof entryValue === 'string') continue;
      if (!isStringArray(entryValue)) invalidFilter(field, 'string or string array values');
    }
  }
}

function validateResponseCodeFilters(raw: Record<string, unknown>): void {
  const value = raw.responseCodes;
  if (value === undefined) return;
  if (!Array.isArray(value)) invalidFilter('responseCodes', 'an integer array');
  for (const code of value) {
    if (typeof code !== 'number' || !Number.isInteger(code)) {
      throw new OASMockValidationError(
        `Invalid responseCode filter: ${String(code)}. Must be an integer status code`
      );
    }
  }
}

function validateProtocolFilterValues(raw: Record<string, unknown>): void {
  if (raw.protocols === undefined) return;
  for (const protocol of raw.protocols as string[]) {
    if (!VALID_PROTOCOL_SET.has(protocol)) {
      throw new OASMockValidationError(
        `Invalid protocol filter: ${protocol}. Must be one of: ${VALID_PROTOCOLS.join(', ')}`
      );
    }
  }
}

/**
 * Validates filter shapes and values the server rejects before upgrade.
 */
export function validateStreamFilters(filters: INormalizedStreamFilters): void {
  if (!isRecord(filters)) {
    throw new OASMockValidationError('Stream filters must be an object');
  }
  const raw = filters as unknown as Record<string, unknown>;
  validateStringFilterFields(raw);
  validateFieldMapFilters(raw);
  validateResponseCodeFilters(raw);
  validateProtocolFilterValues(raw);
}

export const GLOB_REGEX_CACHE_MAX_ENTRIES = 512;

const GLOB_REGEX_CACHE = new Map<string, RegExp>();

function compileGlobRegex(pattern: string): RegExp {
  return new RegExp(
    `^${pattern
      .split('*')
      .map((segment) => segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*')}$`
  );
}

function compileGlob(pattern: string): RegExp {
  const cached = GLOB_REGEX_CACHE.get(pattern);
  if (cached) {
    GLOB_REGEX_CACHE.delete(pattern);
    GLOB_REGEX_CACHE.set(pattern, cached);
    return cached;
  }

  const regex = compileGlobRegex(pattern);
  if (GLOB_REGEX_CACHE.size >= GLOB_REGEX_CACHE_MAX_ENTRIES) {
    const leastRecentlyUsed = GLOB_REGEX_CACHE.keys().next().value;
    if (leastRecentlyUsed !== undefined) GLOB_REGEX_CACHE.delete(leastRecentlyUsed);
  }
  GLOB_REGEX_CACHE.set(pattern, regex);
  return regex;
}

/**
 * Matches a value against a glob pattern where '*' matches any sequence.
 */
export function matchGlob(pattern: string, value: string): boolean {
  return compileGlob(pattern).test(value);
}

/** Internal test helper: current number of cached glob regexes. */
export function getGlobRegexCacheSize(): number {
  return GLOB_REGEX_CACHE.size;
}

/** Internal test helper: whether a glob pattern currently has a cached regex. */
export function hasGlobRegexCacheEntry(pattern: string): boolean {
  return GLOB_REGEX_CACHE.has(pattern);
}

/** Internal test helper: clears cached glob regexes. */
export function clearGlobRegexCache(): void {
  GLOB_REGEX_CACHE.clear();
}
