/**
 * Structured metadata accepted by the OASMockApiError options constructor.
 */
export interface IOASMockApiErrorOptions {
  message: string;
  status?: number;
  details?: unknown;
  cause?: unknown;
  exampleId?: string;
}

/**
 * Structured metadata accepted by the OASMockValidationError options constructor.
 */
export interface IOASMockValidationErrorOptions {
  message: string;
  cause?: unknown;
}

function resolveErrorOptions<T extends { message: string }>(
  messageOrOptions: unknown,
  errorName: string,
  buildPositional: () => T
): T {
  if (typeof messageOrOptions === 'string') {
    return buildPositional();
  }
  if (
    typeof messageOrOptions !== 'object' ||
    messageOrOptions === null ||
    Array.isArray(messageOrOptions)
  ) {
    throw new TypeError(`${errorName} options must be a non-null object`);
  }
  const message = (messageOrOptions as { message?: unknown }).message;
  if (typeof message !== 'string' || message.trim().length === 0) {
    throw new TypeError(`${errorName} options.message must be a non-empty string`);
  }
  return messageOrOptions as T;
}

/**
 * Error thrown when the OASMock control API responds with an error payload or
 * returns a malformed response that cannot be represented by the SDK types.
 * Deletion-related errors also carry the failing `exampleId` when available.
 */
export class OASMockApiError extends Error {
  readonly status?: number;
  readonly details?: unknown;
  readonly exampleId?: string;

  constructor(options: IOASMockApiErrorOptions);
  /**
   * @deprecated Pass an options object instead:
   * `new OASMockApiError({ message, status, details, cause, exampleId })`.
   */
  constructor(
    message: string,
    status?: number,
    details?: unknown,
    cause?: unknown,
    exampleId?: string
  );
  constructor(
    messageOrOptions: string | IOASMockApiErrorOptions,
    status?: number,
    details?: unknown,
    cause?: unknown,
    exampleId?: string
  ) {
    const options = resolveErrorOptions<IOASMockApiErrorOptions>(
      messageOrOptions,
      'OASMockApiError',
      () => ({ message: messageOrOptions as string, status, details, cause, exampleId })
    );
    super(options.message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'OASMockApiError';
    this.status = options.status;
    this.details = options.details;
    this.exampleId = options.exampleId;
  }
}

/**
 * Error thrown when SDK input validation fails before any network request is
 * made (invalid durations, namespaces, conditions, async options, etc.).
 */
export class OASMockValidationError extends Error {
  constructor(options: IOASMockValidationErrorOptions);
  /**
   * @deprecated Pass an options object instead:
   * `new OASMockValidationError({ message, cause })`.
   */
  constructor(message: string, cause?: unknown);
  constructor(messageOrOptions: string | IOASMockValidationErrorOptions, cause?: unknown) {
    const options = resolveErrorOptions<IOASMockValidationErrorOptions>(
      messageOrOptions,
      'OASMockValidationError',
      () => ({ message: messageOrOptions as string, cause })
    );
    super(options.message, options.cause === undefined ? undefined : { cause: options.cause });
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
