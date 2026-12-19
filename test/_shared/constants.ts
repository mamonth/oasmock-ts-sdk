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
