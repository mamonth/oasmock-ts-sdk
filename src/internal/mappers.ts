import type {
  AddExampleRequest,
  ExampleResponse,
  GetRequestsData,
  NewExampleRequestAsync,
} from '../client/generated/types.gen';
import { DEFAULT_RESPONSE_CODE } from '../constants';
import { OASMockValidationError } from '../errors';
import type {
  IAsyncExampleRequest,
  IGetRequestHistoryOptions,
  IRequestConditions,
  IResponseData,
} from '../types';
import { normalizeAsyncExampleRequest, resolveDropKind } from './async-request';
import { parseDurationToMs, resolveDelayMs, resolveTtlSeconds } from './duration';

export { resolveDropKind } from './async-request';

/**
 * Normalizes response headers into a single string value per header, joining
 * multi-value headers with ', ' while preserving key order.
 */
function normalizeHeaders(
  headers?: Record<string, string | string[]>
): Record<string, string> | undefined {
  if (headers === undefined) return undefined;

  return Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [
      key,
      Array.isArray(value) ? value.join(', ') : value,
    ])
  );
}

/**
 * Maps SDK response data into the wire-format example response object.
 */
export function mapResponseDataToExampleResponse(data: IResponseData): ExampleResponse {
  return {
    code: data.code ?? DEFAULT_RESPONSE_CODE,
    headers: normalizeHeaders(data.headers),
    body: data.body,
  };
}

/**
 * Maps request conditions and response data into an AddExampleRequest payload.
 */
export function mapConditionsToAddExampleRequest(
  conditions: IRequestConditions,
  responseData: IResponseData,
  once?: boolean,
  validate?: boolean
): AddExampleRequest {
  const { path, method, ...restConditions } = conditions;
  const request: AddExampleRequest = {
    path,
    method,
    once: once ?? responseData.once,
    validate: validate ?? responseData.validate,
    ...(responseData.ttl !== undefined ? { ttl: resolveTtlSeconds(responseData.ttl) } : {}),
    ...(responseData.delay !== undefined ? { delay: resolveDelayMs(responseData.delay) } : {}),
    ...(responseData.drop !== undefined ? { drop: resolveDropKind(responseData.drop) } : {}),
    conditions:
      Object.keys(restConditions).length > 0
        ? (restConditions as AddExampleRequest['conditions'])
        : undefined,
    response: mapResponseDataToExampleResponse(responseData),
  };
  return request;
}

/**
 * Maps async example parameters into the AsyncAPI branch of AddExampleRequest.
 */
export function mapAsyncExampleToRequest(params: IAsyncExampleRequest): NewExampleRequestAsync {
  const {
    channel,
    protocol,
    conditions,
    interval,
    delay,
    code,
    headers,
    drop,
    once,
    ttl,
    validate,
    payload,
  } = normalizeAsyncExampleRequest(params);
  const normalizedHeaders = normalizeHeaders(headers);
  return {
    channel,
    ...(protocol !== undefined ? { protocol } : {}),
    conditions:
      conditions && Object.keys(conditions).length > 0
        ? (conditions as NewExampleRequestAsync['conditions'])
        : undefined,
    ...(interval !== undefined ? { interval } : {}),
    ...(delay !== undefined ? { delay } : {}),
    ...(drop !== undefined ? { drop } : {}),
    ...(once !== undefined ? { once } : {}),
    ...(ttl !== undefined ? { ttl } : {}),
    ...(validate !== undefined ? { validate } : {}),
    response: {
      code: code ?? DEFAULT_RESPONSE_CODE,
      ...(normalizedHeaders !== undefined ? { headers: normalizedHeaders } : {}),
      body: payload as ExampleResponse['body'],
    },
  };
}

/**
 * Maps history options into the wire-format query params for the requests endpoint.
 */
export function mapHistoryOptionsToGetRequestsData(
  options?: IGetRequestHistoryOptions
): GetRequestsData['query'] {
  if (options === undefined) return undefined;
  if (!isRecord(options)) {
    throw new OASMockValidationError('Request history options must be an object');
  }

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
  } = options;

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

function isRecord(value: unknown): boolean {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assignFieldFilters(
  query: Record<string, unknown>,
  prefix: 'body' | 'query',
  fields?: Record<string, string>
): void {
  if (fields === undefined) return;
  if (!isRecord(fields)) {
    throw new OASMockValidationError(
      `Invalid ${prefix} field filters: expected an object of string values`
    );
  }
  for (const [field, value] of Object.entries(fields)) {
    if (typeof value !== 'string') {
      throw new OASMockValidationError(
        `Invalid ${prefix} field filter "${field}": filters must be string values`
      );
    }
    query[`${prefix}.${field}`] = value;
  }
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
    throw new OASMockValidationError(
      `Invalid relative time format: ${relative}. Expected format like '-10s', '+2h'`
    );
  }

  return Date.now() + sign * offset;
}
