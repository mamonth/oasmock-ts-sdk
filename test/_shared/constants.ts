import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RESOURCES_DIR = join(dirname(fileURLToPath(import.meta.url)), 'resources');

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
export const DEFAULT_OASMOCK_URL = 'http://localhost:19191';

export const TEST_CONSTANTS = {
  OASMOCK_CLI_SUBCOMMAND: 'mock' as const,
  OASMOCK_CLI_FLAGS: {
    FROM: '--from',
    PORT: '--port',
    PREFIX: '--prefix',
    VERBOSE: '--verbose',
  } as const,
  API_SPEC_PATH: join(RESOURCES_DIR, 'test-api.yaml'),
  ASYNC_API_SPEC_PATH: join(RESOURCES_DIR, 'test-async.yaml'),
  SIGNALR_API_SPEC_PATH: join(RESOURCES_DIR, 'test-signalr.yaml'),
} as const;

export const TEST_PREFIXES = {
  V1: '/v1',
  ASYNC: '/schema-prefix',
} as const;

export const TEST_API_PATHS = {
  PING: '/ping',
  ECHO: '/echo',
  STATEFUL: '/stateful',
  DELAYED: '/delayed',
} as const;

export const ASYNC_TEST_CHANNELS = {
  UPDATES: `${TEST_PREFIXES.ASYNC}/user/updates`,
  NOTIFICATIONS: `${TEST_PREFIXES.ASYNC}/user/notifications`,
  HTTP_GREETING: `${TEST_PREFIXES.ASYNC}/greeting`,
} as const;

export const SIGNALR_TEST = {
  HUB_PATH: `${TEST_PREFIXES.ASYNC}/hub`,
  STREAM_TARGET: 'updates',
  CHANNEL: `${TEST_PREFIXES.ASYNC}/updates`,
} as const;

export const SERVER_ERRORS = {
  NO_EXAMPLE_AVAILABLE: { error: 'No example available' },
} as const;

export const PUBLIC_RUNTIME_EXPORTS = [
  'ManagementStream',
  'MockSDK',
  'MockSDKAsyncChannel',
  'MockSDKAsyncEventExample',
  'MockSDKAsyncExample',
  'MockSDKAsyncReplyExample',
  'MockSDKConsumer',
  'MockSDKRequest',
  'OASMockApiError',
  'OASMockValidationError',
  'SDKEvent',
] as const;

export const PUBLIC_TYPE_EXPORTS = [
  'AsyncTrigger',
  'ConditionType',
  'CookieRecord',
  'HeaderRecord',
  'IAsyncChannel',
  'IAsyncChannelActions',
  'IAsyncEventExample',
  'IAsyncExample',
  'IAsyncExampleRegistrar',
  'IAsyncExampleRequest',
  'IAsyncPushOptions',
  'IAsyncReplyExample',
  'IAsyncReplyResponse',
  'IClearExamplesOptions',
  'IConsumer',
  'IConsumerActions',
  'IConsumerEnvelope',
  'IConsumerStream',
  'IDisconnectOptions',
  'IEventEnvelope',
  'IExampleCleanupResult',
  'IExampleEnvelope',
  'IExampleIds',
  'IExampleRegistrar',
  'IFireEventOptions',
  'IGetRequestHistoryOptions',
  'IManageEnvelope',
  'IMockSDKConsumerInit',
  'IMockSDKOptions',
  'IOASMockApiErrorOptions',
  'IOASMockValidationErrorOptions',
  'IPushEnvelope',
  'IPushMessageOptions',
  'IRequestConditions',
  'IRequestEnvelope',
  'IRequestHistoryItem',
  'IResponseData',
  'IResponseEnvelope',
  'IScheduleEnvelope',
  'IStateApi',
  'IStreamDebugRecord',
  'IStreamEnvelopeMap',
  'IStreamFilters',
  'ISubscribedEnvelope',
  'TAsyncConditions',
  'TAsyncProtocol',
  'TConditionType',
  'TConsumerProtocol',
  'TDropKind',
  'TDuration',
  'TDurationMs',
  'TDurationSec',
  'TDurationString',
  'THistoryDirection',
  'THistoryMethod',
  'TMethod',
  'TProtocol',
  'TStateMap',
  'TStateOperator',
  'TStateSnapshot',
  'TStateValues',
  'TStateWriteValue',
  'TStreamDebugLogger',
  'TStreamDebugReason',
  'TStreamHostType',
  'TWebSocketFactory',
  'Unsubscribe',
  'URLSearchParamsInit',
  'WebSocketLike',
] as const;
