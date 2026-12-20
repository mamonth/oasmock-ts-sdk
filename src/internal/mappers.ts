import type {
  AddExampleRequest,
  ExampleResponse,
  NewExampleRequestAsync,
} from '../client/generated/types.gen';
import { DEFAULT_RESPONSE_CODE } from '../constants';
import type { IAsyncExampleRequest, IRequestConditions, IResponseData } from '../types';
import { normalizeAsyncExampleRequest, resolveDropKind } from './async-request';
import { resolveDelayMs, resolveTtlSeconds } from './duration';
import { normalizeHeaders } from './headers';
import { validateRequestConditions, validateResponseData } from './validation';

function mapValidatedResponseData(data: IResponseData): ExampleResponse {
  return {
    code: data.code ?? DEFAULT_RESPONSE_CODE,
    headers: normalizeHeaders(data.headers),
    body: data.body,
  };
}

/**
 * Maps SDK response data into the wire-format example response object.
 */
export function mapResponseDataToExampleResponse(data: IResponseData): ExampleResponse {
  return mapValidatedResponseData(validateResponseData(data));
}

/**
 * Maps request conditions and response data into an AddExampleRequest payload.
 */
export function mapConditionsToAddExampleRequest(
  conditions: IRequestConditions,
  responseData: IResponseData
): AddExampleRequest {
  const validatedConditions = validateRequestConditions(conditions);
  const validatedResponse = validateResponseData(responseData);
  const { path, method, ...restConditions } = validatedConditions;
  const request: AddExampleRequest = {
    path,
    method,
    once: validatedResponse.once,
    validate: validatedResponse.validate,
    ...(validatedResponse.ttl !== undefined
      ? { ttl: resolveTtlSeconds(validatedResponse.ttl) }
      : {}),
    ...(validatedResponse.delay !== undefined
      ? { delay: resolveDelayMs(validatedResponse.delay) }
      : {}),
    ...(validatedResponse.drop !== undefined
      ? { drop: resolveDropKind(validatedResponse.drop) }
      : {}),
    conditions:
      Object.keys(restConditions).length > 0
        ? (restConditions as AddExampleRequest['conditions'])
        : undefined,
    response: mapValidatedResponseData(validatedResponse),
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
      ...(headers !== undefined ? { headers } : {}),
      body: payload as ExampleResponse['body'],
    },
  };
}
