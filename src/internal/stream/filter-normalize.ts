import { VALID_PROTOCOLS } from '../../constants';
import { OASMockValidationError } from '../../errors';
import type { IStreamFilters, TProtocol } from '../../types';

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

function toList<T>(value: T | readonly T[] | undefined): T[] | undefined {
  if (value === undefined) return undefined;
  const list = Array.isArray(value) ? [...value] : [value as T];
  return list.length > 0 ? list : undefined;
}

function toFieldMap(
  fields: Record<string, string | readonly string[]> | undefined
): Record<string, string[]> | undefined {
  if (!fields) return undefined;
  const entries = Object.entries(fields).filter(([, value]) =>
    Array.isArray(value) ? value.length > 0 : true
  );
  if (entries.length === 0) return undefined;
  return Object.fromEntries(
    entries.map(([key, value]) => [key, Array.isArray(value) ? [...value] : [value as string]])
  );
}

/**
 * Normalizes a user filter object into array/map form.
 */
export function normalizeStreamFilters(filters: IStreamFilters): INormalizedStreamFilters {
  const normalized: INormalizedStreamFilters = {
    events: toList(filters.events)?.map((event) => (event === '' ? '*' : event)),
    channels: toList(filters.channels),
    types: toList(filters.types),
    methods: toList(filters.methods),
    paths: toList(filters.paths),
    pathGlobs: toList(filters.pathGlobs),
    pathPrefixes: toList(filters.pathPrefixes),
    protocols: toList(filters.protocols),
    responseCodes: toList(filters.responseCodes),
    bodyFields: toFieldMap(filters.bodyFields),
    queryFields: toFieldMap(filters.queryFields),
  };

  return Object.fromEntries(
    Object.entries(normalized).filter(([, value]) => value !== undefined)
  ) as INormalizedStreamFilters;
}

/**
 * Validates filter values the server rejects before upgrade.
 */
export function validateStreamFilters(filters: INormalizedStreamFilters): void {
  for (const protocol of filters.protocols ?? []) {
    if (!VALID_PROTOCOLS.includes(protocol as TProtocol)) {
      throw new OASMockValidationError(
        `Invalid protocol filter: ${protocol}. Must be one of: ${VALID_PROTOCOLS.join(', ')}`
      );
    }
  }

  for (const code of filters.responseCodes ?? []) {
    if (!Number.isInteger(code)) {
      throw new OASMockValidationError(
        `Invalid responseCode filter: ${code}. Must be an integer status code`
      );
    }
  }
}

const GLOB_REGEX_CACHE = new Map<string, RegExp>();

function compileGlob(pattern: string): RegExp {
  const cached = GLOB_REGEX_CACHE.get(pattern);
  if (cached) return cached;

  const regex = new RegExp(
    `^${pattern
      .split('*')
      .map((segment) => segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*')}$`
  );
  GLOB_REGEX_CACHE.set(pattern, regex);
  return regex;
}

/**
 * Matches a value against a glob pattern where '*' matches any sequence.
 */
export function matchGlob(pattern: string, value: string): boolean {
  return compileGlob(pattern).test(value);
}
