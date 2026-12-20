import type { GetRequestsData } from '../client/generated/types.gen';
import {
  HISTORY_DIRECTION_SET,
  HISTORY_LIMIT_MAX,
  HISTORY_LIMIT_MIN,
  HISTORY_METHOD_SET,
  HISTORY_METHODS,
  HISTORY_ORDER_SET,
  HISTORY_ORDERS,
  VALID_PROTOCOL_SET,
  VALID_PROTOCOLS,
} from '../constants';
import { OASMockApiError, OASMockValidationError } from '../errors';
import type {
  IGetRequestHistoryOptions,
  IRequestHistoryItem,
  THistoryDirection,
  THistoryMethod,
  TProtocol,
} from '../types';
import { extractResponseArray } from './api-result';
import { parseDurationToMs } from './duration';
import { isPlainObject, isRecord } from './guards';

type TServerEnumParser<T extends string> = (value: unknown, record: unknown) => T;

/**
 * Builds a parser for a server-record enum field, preserving the supplied
 * error message and the malformed record as error details.
 */
function createServerEnumParser<T extends string>(
  allowed: ReadonlySet<string>,
  errorMessage: (value: unknown) => string
): TServerEnumParser<T> {
  return (value, record) => {
    if (typeof value !== 'string' || !allowed.has(value)) {
      throw new OASMockApiError({ message: errorMessage(value), details: record });
    }
    return value as T;
  };
}

const parseHistoryMethod = createServerEnumParser<THistoryMethod>(
  HISTORY_METHOD_SET,
  (value) => `Invalid request history method: ${String(value)}`
);
const parseHistoryProtocol = createServerEnumParser<TProtocol>(
  VALID_PROTOCOL_SET,
  (value) => `Invalid request history protocol: ${String(value)}`
);
const parseHistoryDirection = createServerEnumParser<THistoryDirection>(
  HISTORY_DIRECTION_SET,
  (value) => `Invalid request history direction: ${String(value)}`
);

type THistoryFieldParser = (value: unknown, record: unknown) => unknown;

function isFiniteInteger(value: unknown): boolean {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value);
}

function isHeaderValue(value: unknown): boolean {
  return (
    typeof value === 'string' ||
    (Array.isArray(value) && value.every((entry) => typeof entry === 'string'))
  );
}

function isHeadersRecord(value: unknown): boolean {
  return isPlainObject(value) && Object.values(value).every(isHeaderValue);
}

function isHistoryBody(value: unknown): boolean {
  if (value === null) return true;
  if (typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  return Array.isArray(value) || isRecord(value);
}

function createServerFieldParser(
  field: keyof IRequestHistoryItem,
  expected: string,
  isValid: (value: unknown) => boolean
): THistoryFieldParser {
  return (value, record) => {
    if (!isValid(value)) {
      throw new OASMockApiError({
        message: `Invalid request history ${field}: expected ${expected}`,
        details: record,
      });
    }
    return value;
  };
}

const parseHistoryInteger = (field: keyof IRequestHistoryItem): THistoryFieldParser =>
  createServerFieldParser(field, 'a finite integer', isFiniteInteger);
const parseHistoryString = (field: keyof IRequestHistoryItem): THistoryFieldParser =>
  createServerFieldParser(field, 'a string', (value) => typeof value === 'string');
const parseHistoryBody = createServerFieldParser(
  'body',
  'a string, finite number, boolean, array, object, or null',
  isHistoryBody
);
const parseHistoryHeaders = createServerFieldParser(
  'headers',
  'an object of string or string-array values',
  isHeadersRecord
);

const HISTORY_ITEM_FIELDS: ReadonlyArray<{
  readonly field: keyof IRequestHistoryItem;
  readonly parse?: THistoryFieldParser;
}> = [
  { field: 'seq', parse: parseHistoryInteger('seq') },
  { field: 'ts', parse: parseHistoryInteger('ts') },
  { field: 'url', parse: parseHistoryString('url') },
  { field: 'method', parse: parseHistoryMethod },
  { field: 'protocol', parse: parseHistoryProtocol },
  { field: 'direction', parse: parseHistoryDirection },
  { field: 'resolvedPath', parse: parseHistoryString('resolvedPath') },
  { field: 'responseCode', parse: parseHistoryInteger('responseCode') },
  { field: 'delay', parse: parseHistoryInteger('delay') },
  { field: 'body', parse: parseHistoryBody },
  { field: 'headers', parse: parseHistoryHeaders },
];

function parseHistoryRecord(item: unknown): Record<string, unknown> {
  if (!isRecord(item)) {
    throw new OASMockApiError({
      message: 'Malformed request history item: expected an object',
      details: item,
    });
  }
  return item;
}

/**
 * Maps one validated server request-history record to the SDK history shape.
 */
export function mapHistoryItem(item: unknown): IRequestHistoryItem {
  const record = parseHistoryRecord(item);
  const historyItem: Record<string, unknown> = {};
  for (const { field, parse } of HISTORY_ITEM_FIELDS) {
    const value = record[field];
    if (value === undefined) continue;
    historyItem[field] = parse === undefined ? value : parse(value, item);
  }
  return historyItem as IRequestHistoryItem;
}

/**
 * Validates the history response container and maps every request record.
 */
export function mapRequestHistoryResponse(response: unknown): IRequestHistoryItem[] {
  const items = extractResponseArray(response, 'data', 'request history response');
  return items.map(mapHistoryItem);
}

const HISTORY_OPTION_KEYS = [
  'path',
  'pathGlob',
  'pathPrefix',
  'method',
  'protocol',
  'responseCode',
  'bodyFields',
  'queryFields',
  'order',
  'fromSeq',
  'limit',
  'offset',
  'since',
  'till',
] as const;
const HISTORY_OPTION_KEY_SET = new Set<string>(HISTORY_OPTION_KEYS);

function assertOptionalString(value: unknown, name: string): void {
  if (value !== undefined && typeof value !== 'string') {
    throw new OASMockValidationError({
      message: `Invalid request history ${name}: expected a string`,
    });
  }
}

function assertOptionalInteger(
  value: unknown,
  name: string,
  bounds: { min?: number; max?: number } = {}
): void {
  if (value === undefined) return;
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new OASMockValidationError({
      message: `Invalid request history ${name}: expected an integer`,
    });
  }
  if (bounds.min !== undefined && value < bounds.min) {
    throw new OASMockValidationError({
      message: `Invalid request history ${name}: must be at least ${bounds.min}`,
    });
  }
  if (bounds.max !== undefined && value > bounds.max) {
    throw new OASMockValidationError({
      message: `Invalid request history ${name}: must be at most ${bounds.max}`,
    });
  }
}

function assertOptionalEnum(
  value: unknown,
  name: string,
  allowed: ReadonlySet<string>,
  allowedValues: readonly string[]
): void {
  if (value === undefined) return;
  if (typeof value !== 'string' || !allowed.has(value)) {
    throw new OASMockValidationError({
      message: `Invalid request history ${name}: ${String(value)}. Must be one of: ${allowedValues.join(', ')}`,
    });
  }
}

function assertOptionalTimeBound(value: unknown, name: string): void {
  if (value === undefined) return;
  if (typeof value === 'string') return;
  if (typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value)) return;
  throw new OASMockValidationError({
    message: `Invalid request history ${name}: expected epoch milliseconds or a relative time string`,
  });
}

function validateFieldFilters(
  fields: unknown,
  prefix: 'body' | 'query'
): Record<string, string> | undefined {
  if (fields === undefined) return undefined;
  if (!isRecord(fields)) {
    throw new OASMockValidationError({
      message: `Invalid ${prefix} field filters: expected an object of string values`,
    });
  }
  for (const [field, value] of Object.entries(fields)) {
    if (field.trim() === '') {
      throw new OASMockValidationError({
        message: `Invalid ${prefix} field filter "${field}": field name must not be empty`,
      });
    }
    if (typeof value !== 'string') {
      throw new OASMockValidationError({
        message: `Invalid ${prefix} field filter "${field}": filters must be string values`,
      });
    }
  }
  return fields as Record<string, string>;
}

/**
 * Validates request-history options and rejects unknown option keys.
 */
export function validateHistoryOptions(
  options: IGetRequestHistoryOptions | undefined
): IGetRequestHistoryOptions | undefined {
  if (options === undefined) return undefined;
  if (!isRecord(options)) {
    throw new OASMockValidationError({ message: 'Request history options must be an object' });
  }

  const record = options as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!HISTORY_OPTION_KEY_SET.has(key)) {
      throw new OASMockValidationError({ message: `Unknown request history option: ${key}` });
    }
  }

  assertOptionalString(record.path, 'path');
  assertOptionalString(record.pathGlob, 'pathGlob');
  assertOptionalString(record.pathPrefix, 'pathPrefix');
  assertOptionalEnum(record.method, 'method', HISTORY_METHOD_SET, HISTORY_METHODS);
  assertOptionalEnum(record.protocol, 'protocol', VALID_PROTOCOL_SET, VALID_PROTOCOLS);
  assertOptionalEnum(record.order, 'order', HISTORY_ORDER_SET, HISTORY_ORDERS);
  assertOptionalInteger(record.responseCode, 'responseCode');
  assertOptionalInteger(record.fromSeq, 'fromSeq', { min: 0 });
  assertOptionalInteger(record.limit, 'limit', {
    min: HISTORY_LIMIT_MIN,
    max: HISTORY_LIMIT_MAX,
  });
  assertOptionalInteger(record.offset, 'offset', { min: 0 });
  assertOptionalTimeBound(record.since, 'since');
  assertOptionalTimeBound(record.till, 'till');
  validateFieldFilters(record.bodyFields, 'body');
  validateFieldFilters(record.queryFields, 'query');

  return options;
}

/**
 * Parses a relative time string like '-10s' or '+2h' into an epoch-ms timestamp.
 */
function parseRelativeTime(relative: string | undefined): number | undefined {
  if (!relative) return undefined;

  const sign = relative.startsWith('-') ? -1 : 1;
  const body = relative.startsWith('-') || relative.startsWith('+') ? relative.slice(1) : relative;
  let offset: number;

  try {
    offset = parseDurationToMs(body);
  } catch {
    throw new OASMockValidationError({
      message: `Invalid relative time format: ${relative}. Expected format like '-10s', '+2h'`,
    });
  }

  return Date.now() + sign * offset;
}

/**
 * Attaches validated field filters to the query under their wire key prefix.
 */
function assignFieldFilters(
  query: Record<string, unknown>,
  prefix: 'body' | 'query',
  fields?: Record<string, string>
): void {
  if (fields === undefined) return;
  for (const [field, value] of Object.entries(fields)) {
    query[`${prefix}.${encodeURIComponent(field)}`] = value;
  }
}

/**
 * Maps already-validated history options into the wire-format query params
 * without re-validating them.
 */
export function mapValidatedHistoryOptionsToGetRequestsData(
  validated: IGetRequestHistoryOptions | undefined
): GetRequestsData['query'] {
  if (validated === undefined) return undefined;

  const {
    since,
    till,
    pathGlob,
    pathPrefix,
    responseCode,
    bodyFields,
    queryFields,
    fromSeq,
    ...rest
  } = validated;

  const query: Record<string, unknown> = {
    ...rest,
    ...(pathGlob !== undefined ? { path_glob: pathGlob } : {}),
    ...(pathPrefix !== undefined ? { path_prefix: pathPrefix } : {}),
    ...(responseCode !== undefined ? { response_code: responseCode } : {}),
    ...(fromSeq !== undefined ? { from_seq: fromSeq } : {}),
    time_from: typeof since === 'string' ? parseRelativeTime(since) : since,
    time_till: typeof till === 'string' ? parseRelativeTime(till) : till,
  };

  assignFieldFilters(query, 'body', bodyFields);
  assignFieldFilters(query, 'query', queryFields);

  return Object.fromEntries(
    Object.entries(query).filter(([_, v]) => v !== undefined)
  ) as GetRequestsData['query'];
}

/**
 * Validates and maps history options into the wire-format query params for the
 * requests endpoint.
 */
export function mapHistoryOptionsToGetRequestsData(
  options?: IGetRequestHistoryOptions
): GetRequestsData['query'] {
  return mapValidatedHistoryOptionsToGetRequestsData(validateHistoryOptions(options));
}
