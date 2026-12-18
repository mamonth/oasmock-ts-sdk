/**
 * Path suffix appended to the base URL to reach the mock server endpoints.
 */
export const MOCK_PATH_SUFFIX = '/_mock';

/**
 * HTTP status code used for mock responses when IResponseData.code is omitted.
 */
export const DEFAULT_RESPONSE_CODE = 200;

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
 * Valid transport protocols used by filters and request history.
 */
export const VALID_PROTOCOLS = ['http', 'ws', 'signalr'] as const;

/**
 * Valid drop kinds for reply/response examples.
 */
export const VALID_DROP_KINDS = ['reset', 'close'] as const;

/**
 * Default timeouts used by integration test tooling (milliseconds).
 */
export const DEFAULT_TIMEOUTS = {
  INTEGRATION_TEST: 30000,
  INTEGRATION_HOOK: 30000,
  SERVER_START: 15000,
  SERVER_STOP: 5000,
  SERVER_TERM_GRACE: 2000,
} as const;

/**
 * Defaults for `MockSDK.clearExamples()`.
 */
export const EXAMPLE_CLEANUP_DEFAULTS = {
  CONCURRENCY: 8,
  TIMEOUT_MS: 30000,
} as const;

/**
 * Shared values used by integration tests and test helpers.
 */
export const TEST_CONSTANTS = {
  DEFAULT_OASMOCK_PORT: 19191,
  OASMOCK_CLI_SUBCOMMAND: 'mock' as const,
  OASMOCK_CLI_FLAGS: {
    FROM: '--from',
    PORT: '--port',
    PREFIX: '--prefix',
    VERBOSE: '--verbose',
  } as const,
  API_SPEC_PATH: './test/_shared/resources/test-api.yaml',
  ASYNC_API_SPEC_PATH: './test/_shared/resources/test-async.yaml',
} as const;
