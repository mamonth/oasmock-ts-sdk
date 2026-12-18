import type {
  AddExampleRequest,
  ExampleResponse,
  GetRequestsData,
  NewExampleRequestAsync,
} from '../client/generated/types.gen';
import { DEFAULT_RESPONSE_CODE } from '../constants';
import type {
  IAsyncExampleRequest,
  IGetRequestHistoryOptions,
  IRequestConditions,
  IResponseData,
} from '../types';
import { normalizeAsyncExampleRequest, resolveDropKind } from './async-request';
import { resolveDelayMs } from './duration';

export { resolveDropKind } from './async-request';

/**
 * Maps SDK response data into the wire-format example response object.
 */
export function mapResponseDataToExampleResponse(data: IResponseData): ExampleResponse {
  return {
    code: data.code ?? DEFAULT_RESPONSE_CODE,
    headers: data.headers as Record<string, string> | undefined,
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
    ...(responseData.ttl !== undefined ? { ttl: responseData.ttl } : {}),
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
      ...(headers !== undefined ? { headers: headers as Record<string, string> } : {}),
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
  if (!options) return undefined;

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

  for (const [field, value] of Object.entries(bodyFields ?? {})) {
    query[`body.${field}`] = Array.isArray(value) ? [...value] : value;
  }
  for (const [field, value] of Object.entries(queryFields ?? {})) {
    query[`query.${field}`] = Array.isArray(value) ? [...value] : value;
  }

  return Object.fromEntries(
    Object.entries(query).filter(([_, v]) => v !== undefined)
  ) as GetRequestsData['query'];
}

/**
 * Parses a relative time string like '-10s' or '+2h' into an epoch-ms timestamp.
 */
function parseRelativeTime(relative: string | undefined): number | undefined {
  if (!relative) return undefined;

  const now = Date.now();
  const match = relative.match(/^([+-]?)(\d+)([smhd])$/);
  if (!match) {
    throw new Error(
      `Invalid relative time format: ${relative}. Expected format like '-10s', '+2h'`
    );
  }

  const [, sign, amount, unit] = match;
  // amount and unit are guaranteed by regex pattern
  const value = parseInt(amount as string, 10);
  let multiplier = 1000; // seconds

  switch (unit as string) {
    case 's':
      multiplier = 1000;
      break;
    case 'm':
      multiplier = 1000 * 60;
      break;
    case 'h':
      multiplier = 1000 * 60 * 60;
      break;
    case 'd':
      multiplier = 1000 * 60 * 60 * 24;
      break;
  }

  const offset = value * multiplier;
  return sign === '-' ? now - offset : now + offset;
}
