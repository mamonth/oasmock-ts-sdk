import { extractErrorReason, OASMockApiError } from '../errors';
import { isRecord } from './guards';

/**
 * Minimal shape of a generated-client result carrying an error and response.
 */
export interface IApiResult {
  error?: unknown;
  response?: { status?: number };
}

/**
 * Shape of a successful mock-server action response.
 */
export type TActionResponse = Record<string, unknown> & {
  success?: boolean;
  message?: string;
};

function extractErrorStatus(cause: unknown): number | undefined {
  if (!isRecord(cause)) return undefined;
  if (typeof cause.status === 'number') return cause.status;
  const response = cause.response;
  if (isRecord(response) && typeof response.status === 'number') return response.status;
  return undefined;
}

/**
 * Builds an OASMockApiError from a generated-client result, preserving the
 * server reason, status, and raw details/cause.
 */
export function apiErrorFromResult(result: IApiResult, fallback: string): OASMockApiError {
  return new OASMockApiError({
    message: extractErrorReason(result.error) ?? fallback,
    status: result.response?.status,
    details: result.error,
    cause: result.error,
  });
}

/**
 * Throws an OASMockApiError when a generated-client result carries an error.
 */
export function assertNoApiError(result: IApiResult, fallback: string): void {
  if (result.error !== undefined) {
    throw apiErrorFromResult(result, fallback);
  }
}

/**
 * Normalizes an unexpected thrown value from the generated client (for example
 * invalid JSON on a 200 response) into an OASMockApiError with cause/status.
 */
export function normalizeUnexpectedApiError(cause: unknown, fallback: string): OASMockApiError {
  if (cause instanceof OASMockApiError) return cause;
  const status = extractErrorStatus(cause);
  return new OASMockApiError({
    message: extractErrorReason(cause) ?? fallback,
    ...(status !== undefined ? { status } : {}),
    details: cause,
    cause,
  });
}

/**
 * Success predicate shared by action endpoints: a non-object response or an
 * explicit `success: false` is a failure; data-only object responses succeed.
 */
export function isSuccessResponse(response: unknown): boolean {
  return isRecord(response) && response.success !== false;
}

/**
 * Extracts an optional server response array field, accepting absent responses
 * as empty lists and rejecting malformed containers with OASMockApiError.
 */
export function extractResponseArray(response: unknown, field: string, label: string): unknown[] {
  if (response === undefined) return [];
  if (!isRecord(response)) {
    throw new OASMockApiError({
      message: `Malformed ${label}: expected an object`,
      details: response,
    });
  }
  const value = response[field];
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new OASMockApiError({
      message: `Malformed ${label}: ${field} must be an array`,
      details: response,
    });
  }
  return value;
}

/**
 * Throws an OASMockApiError carrying the original response as details when an
 * action endpoint reports failure.
 */
export function assertActionSuccess(response: unknown, fallback: string): void {
  if (!isSuccessResponse(response)) {
    throw new OASMockApiError({ message: fallback, details: response });
  }
}
