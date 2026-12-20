import { VALID_PROTOCOL_SET, VALID_PROTOCOLS } from '../../constants';
import { OASMockValidationError } from '../../errors';
import type { IStreamFilters } from '../../types';
import { isRecord } from '../guards';
import { STREAM_ENVELOPE_TYPE_SET, STREAM_ENVELOPE_TYPES } from './envelope-metadata';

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

export type TStreamFilterQuerySpec =
  | { readonly kind: 'param'; readonly name: string }
  | { readonly kind: 'number-param'; readonly name: string }
  | { readonly kind: 'field-map'; readonly prefix: string };

export interface IStreamFilterFieldSpec {
  readonly key: keyof INormalizedStreamFilters;
  readonly query: TStreamFilterQuerySpec;
  readonly requestFilter?: true;
  readonly parse: (value: unknown) => unknown;
  readonly validate?: (value: unknown) => void;
  readonly validationOrder?: number;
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

function normalizeStringEntries(
  value: unknown,
  field: string,
  transform: (entries: string[]) => string[]
): string[] | undefined {
  const list = toInputList(value, field);
  if (!list) return undefined;
  return nonEmpty(transform(list));
}

function normalizeEvents(value: unknown): string[] | undefined {
  return normalizeStringEntries(value, 'events', (entries) =>
    entries.map((entry) => (entry === '' ? '*' : entry))
  );
}

function normalizeChannels(value: unknown): string[] | undefined {
  return normalizeStringEntries(value, 'channels', (entries) =>
    entries.filter((entry) => entry !== '')
  );
}

function normalizeTrimmedList(value: unknown, field: string): string[] | undefined {
  return normalizeStringEntries(value, field, (entries) =>
    entries.map((entry) => entry.trim()).filter((entry) => entry.length > 0)
  );
}

function normalizeTypes(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  const types = normalizeTrimmedList(value, 'types');
  if (!types) invalidFilter('types', 'at least one non-empty type');
  return types;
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

function validateResponseCodeFilters(value: unknown): void {
  if (!Array.isArray(value)) return;
  for (const code of value) {
    if (typeof code !== 'number' || !Number.isInteger(code)) {
      throw new OASMockValidationError(
        `Invalid responseCode filter: ${String(code)}. Must be an integer status code`
      );
    }
  }
}

function validateProtocolFilterValues(value: unknown): void {
  if (!Array.isArray(value)) return;
  for (const protocol of value) {
    if (typeof protocol !== 'string' || !VALID_PROTOCOL_SET.has(protocol)) {
      throw new OASMockValidationError(
        `Invalid protocol filter: ${String(protocol)}. Must be one of: ${VALID_PROTOCOLS.join(', ')}`
      );
    }
  }
}

function invalidTypeFilter(token: string, expected: string): never {
  throw new OASMockValidationError(`Invalid types filter: ${token}. ${expected}`);
}

function validateTypeFilterToken(token: string): void {
  const segments = token.split('.');
  if (segments.some((segment) => segment.length === 0)) {
    invalidTypeFilter(token, 'Expected non-empty dot-separated type segments');
  }
  if (token.includes('*')) return;
  const baseType = segments[0] ?? '';
  if (!STREAM_ENVELOPE_TYPE_SET.has(baseType)) {
    invalidTypeFilter(token, `Base type must be one of: ${STREAM_ENVELOPE_TYPES.join(', ')}`);
  }
}

function validateTypeFilterValues(value: unknown): void {
  if (!Array.isArray(value)) return;
  for (const type of value) {
    if (typeof type === 'string') validateTypeFilterToken(type);
  }
}

/**
 * Single source of truth for stream filter field definitions: input parser,
 * query-name/projection metadata, request-filter applicability, and value
 * validators. Tables in filter-query/filter-match derive from this list.
 */
export const STREAM_FILTER_FIELD_SPECS: readonly IStreamFilterFieldSpec[] = [
  {
    key: 'events',
    query: { kind: 'param', name: 'events' },
    parse: normalizeEvents,
  },
  {
    key: 'types',
    query: { kind: 'param', name: 'types' },
    parse: normalizeTypes,
    validate: validateTypeFilterValues,
  },
  {
    key: 'channels',
    query: { kind: 'param', name: 'channels' },
    parse: normalizeChannels,
  },
  {
    key: 'methods',
    query: { kind: 'param', name: 'methods' },
    requestFilter: true,
    parse: (value) => normalizeTrimmedList(value, 'methods'),
  },
  {
    key: 'paths',
    query: { kind: 'param', name: 'paths' },
    requestFilter: true,
    parse: (value) => normalizeTrimmedList(value, 'paths'),
  },
  {
    key: 'pathGlobs',
    query: { kind: 'param', name: 'path_globs' },
    requestFilter: true,
    parse: (value) => normalizeTrimmedList(value, 'pathGlobs'),
  },
  {
    key: 'pathPrefixes',
    query: { kind: 'param', name: 'path_prefixes' },
    requestFilter: true,
    parse: (value) => normalizeTrimmedList(value, 'pathPrefixes'),
  },
  {
    key: 'protocols',
    query: { kind: 'param', name: 'protocols' },
    parse: (value) => normalizeTrimmedList(value, 'protocols'),
    validate: validateProtocolFilterValues,
    validationOrder: 1,
  },
  {
    key: 'responseCodes',
    query: { kind: 'number-param', name: 'response_codes' },
    parse: normalizeResponseCodes,
    validate: validateResponseCodeFilters,
    validationOrder: 0,
  },
  {
    key: 'bodyFields',
    query: { kind: 'field-map', prefix: 'body' },
    requestFilter: true,
    parse: (value) => normalizeFieldMap(value, 'bodyFields'),
  },
  {
    key: 'queryFields',
    query: { kind: 'field-map', prefix: 'query' },
    requestFilter: true,
    parse: (value) => normalizeFieldMap(value, 'queryFields'),
  },
];

const STREAM_FILTER_KEYS = STREAM_FILTER_FIELD_SPECS.map((spec) => spec.key);
const STREAM_FILTER_KEY_SET = new Set<string>(STREAM_FILTER_KEYS);

function assertKnownFilterKeys(source: Record<string, unknown>): void {
  for (const key of Object.keys(source)) {
    if (!STREAM_FILTER_KEY_SET.has(key)) {
      throw new OASMockValidationError(
        `Unknown stream filter: ${key}. Allowed filters: ${STREAM_FILTER_KEYS.join(', ')}`
      );
    }
  }
}

const VALIDATED_FILTER_FIELD_SPECS = STREAM_FILTER_FIELD_SPECS.filter(
  (spec): spec is IStreamFilterFieldSpec & { validate: (value: unknown) => void } =>
    spec.validate !== undefined
).sort((left, right) => (left.validationOrder ?? 0) - (right.validationOrder ?? 0));

/**
 * Parses and validates unknown stream-filter input in one pass, mirroring the
 * server query parser: plural fields and field-map values trim whitespace and
 * drop empty entries; events keep raw values with '' mapped to the '*' glob.
 * Unknown keys and invalid shapes/values throw OASMockValidationError before
 * any connection.
 */
export function parseStreamFilters(filters: unknown): INormalizedStreamFilters {
  if (!isRecord(filters)) {
    throw new OASMockValidationError('Stream filters must be an object');
  }
  const source = filters;
  assertKnownFilterKeys(source);
  const normalized: Record<string, unknown> = {};
  for (const spec of STREAM_FILTER_FIELD_SPECS) {
    const parsed = spec.parse(source[spec.key]);
    if (parsed !== undefined) normalized[spec.key] = parsed;
  }
  for (const spec of VALIDATED_FILTER_FIELD_SPECS) {
    if (normalized[spec.key] !== undefined) {
      spec.validate(normalized[spec.key]);
    }
  }
  return normalized as INormalizedStreamFilters;
}

/**
 * Backwards-compatible typed wrapper around parseStreamFilters.
 */
export function normalizeStreamFilters(filters: IStreamFilters): INormalizedStreamFilters {
  return parseStreamFilters(filters);
}
