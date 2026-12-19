/**
 * Path suffix appended to the base URL to reach the mock server endpoints.
 */
export const MOCK_PATH_SUFFIX = '/_mock';

/**
 * HTTP status code used for mock responses when IResponseData.code is omitted.
 */
export const DEFAULT_RESPONSE_CODE = 200;

/**
 * HTTP methods accepted by mocked request conditions and filters.
 */
export const HTTP_METHODS = ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'HEAD', 'OPTIONS'] as const;

/**
 * Methods shown in request history: HTTP verbs plus `async` for AsyncAPI exchanges.
 */
export const HISTORY_METHODS = [...HTTP_METHODS, 'async'] as const;

/**
 * Directions of async exchanges recorded in request history.
 */
export const HISTORY_DIRECTIONS = ['in', 'out'] as const;

/**
 * Set view of HISTORY_METHODS for fast membership checks.
 */
export const HISTORY_METHOD_SET = new Set<string>(HISTORY_METHODS);

/**
 * Set view of HISTORY_DIRECTIONS for fast membership checks.
 */
export const HISTORY_DIRECTION_SET = new Set<string>(HISTORY_DIRECTIONS);

/**
 * Condition types supported in mock request conditions.
 */
export const VALID_CONDITION_TYPES = [
  'path',
  'query',
  'header',
  'cookie',
  'body',
  'state',
  'env',
  'event',
  'connection',
  'message',
  'channel',
] as const;

export type ConditionType = (typeof VALID_CONDITION_TYPES)[number];

/**
 * Set view of VALID_CONDITION_TYPES for fast membership checks.
 */
export const VALID_CONDITION_TYPE_SET = new Set<string>(VALID_CONDITION_TYPES);

/**
 * Condition types whose runtime-expression key has no request sub-context
 * (e.g. {$event.name} instead of {$request.event.name}).
 */
export const PREFIXED_CONDITION_TYPES = [
  'event',
  'connection',
  'message',
  'channel',
  'state',
  'env',
] as const;

/**
 * Set view of PREFIXED_CONDITION_TYPES for fast membership checks.
 */
export const PREFIXED_CONDITION_TYPE_SET = new Set<string>(PREFIXED_CONDITION_TYPES);

/**
 * Prefixes used to build runtime-expression condition keys.
 */
export const CONDITION_KEY_PREFIXES = {
  REQUEST: '{$request.',
  STATE: '{$state.',
  ENV: '{$env.',
  EVENT: '{$event.',
  CONNECTION: '{$connection.',
  MESSAGE: '{$message.',
  CHANNEL: '{$channel.',
} as const;

/**
 * Default AsyncAPI protocol used when targeting a channel.
 */
export const DEFAULT_ASYNC_PROTOCOL = 'ws' as const;

/**
 * Maximum local delay accepted by the server (24 hours in milliseconds).
 */
export const MAX_DELAY_MS = 86_400_000;

/**
 * Maximum delay accepted by `setTimeout` (2^31 - 1 ms).
 */
export const MAX_TIMER_MS = 2_147_483_647;

/**
 * Valid transport protocols used by filters and request history.
 */
export const VALID_PROTOCOLS = ['http', 'ws', 'signalr'] as const;

/**
 * Set view of VALID_PROTOCOLS for fast membership checks.
 */
export const VALID_PROTOCOL_SET = new Set<string>(VALID_PROTOCOLS);

/**
 * Transport protocols used by connected async consumers.
 */
export const CONSUMER_PROTOCOLS = ['ws', 'signalr'] as const;

/**
 * Set view of CONSUMER_PROTOCOLS for fast membership checks.
 */
export const CONSUMER_PROTOCOL_SET = new Set<string>(CONSUMER_PROTOCOLS);

/**
 * Valid drop kinds for reply/response examples.
 */
export const VALID_DROP_KINDS = ['reset', 'close'] as const;

/**
 * Set view of VALID_DROP_KINDS for fast membership checks.
 */
export const VALID_DROP_KIND_SET = new Set<string>(VALID_DROP_KINDS);

/**
 * Domain stream envelope types selectable by type (event envelopes are selected by name).
 */
export const STREAM_HOST_TYPES = [
  'push',
  'consumer',
  'schedule',
  'request',
  'response',
  'example',
] as const;

/**
 * Control-frame envelope type acknowledging a management stream subscription.
 */
export const STREAM_CONTROL_TYPE = 'subscribed' as const;

/**
 * All stream envelope types selectable by type, including the control frame.
 */
export const STREAM_SELECTOR_TYPES = [...STREAM_HOST_TYPES, STREAM_CONTROL_TYPE] as const;

/**
 * Defaults for `MockSDK.clearExamples()`.
 */
export const EXAMPLE_CLEANUP_DEFAULTS = {
  CONCURRENCY: 8,
  TIMEOUT_MS: 30000,
} as const;
