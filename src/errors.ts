/**
 * Error thrown when the OASMock control API responds with an error payload or
 * returns a malformed response that cannot be represented by the SDK types.
 * Deletion-related errors also carry the failing `exampleId` when available.
 */
export class OASMockApiError extends Error {
  readonly status?: number;
  readonly details?: unknown;
  readonly exampleId?: string;

  constructor(
    message: string,
    status?: number,
    details?: unknown,
    cause?: unknown,
    exampleId?: string
  ) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'OASMockApiError';
    this.status = status;
    this.details = details;
    this.exampleId = exampleId;
  }
}

/**
 * Error thrown when SDK input validation fails before any network request is
 * made (invalid durations, namespaces, conditions, async options, etc.).
 */
export class OASMockValidationError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'OASMockValidationError';
  }
}

/**
 * Extracts a human-readable message from an arbitrary thrown value.
 */
export function errorMessage(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

/**
 * Normalizes an arbitrary thrown value into an Error while preserving Error
 * instances and their stack/cause.
 */
export function toError(reason: unknown): Error {
  return reason instanceof Error ? reason : new Error(errorMessage(reason));
}

/**
 * Extracts a human-readable reason from a transport error or server error
 * payload. Server payloads use `error` as the canonical message field.
 */
export function extractErrorReason(reason: unknown): string | undefined {
  if (typeof reason === 'string') return reason.length > 0 ? reason : undefined;
  if (reason instanceof Error && reason.message.length > 0) return reason.message;
  if (!reason || typeof reason !== 'object') return undefined;

  if ('error' in reason) {
    const value = (reason as { error?: unknown }).error;
    if (typeof value === 'string' && value.length > 0) return value;
  }

  const message = (reason as { message?: unknown }).message;
  if (typeof message === 'string' && message.length > 0) return message;
  return undefined;
}
