import type {
  CONSUMER_PROTOCOLS,
  HISTORY_DIRECTIONS,
  HISTORY_METHODS,
  HTTP_METHODS,
  STREAM_HOST_TYPES,
  VALID_DROP_KINDS,
  VALID_PROTOCOLS,
} from './constants';

export type { ConditionType, TConditionType } from './constants';

/**
 * HTTP method used to match a mocked request.
 */
export type TMethod = (typeof HTTP_METHODS)[number];

/**
 * Transport protocol used by the server (requests, consumer listings, stream filters).
 */
export type TProtocol = (typeof VALID_PROTOCOLS)[number];

/**
 * Transport protocol used by a connected async consumer.
 */
export type TConsumerProtocol = (typeof CONSUMER_PROTOCOLS)[number];

/**
 * Drop behavior for a reply/response example: abort or cleanly close the transport.
 */
export type TDropKind = (typeof VALID_DROP_KINDS)[number];

/**
 * Describes a mock response the server should return for matching requests.
 */
export interface IResponseData {
  /**
   * When true, the example is returned only once.
   */
  once?: boolean;

  /**
   * When true (default), the response is validated against the OpenAPI schema.
   */
  validate?: boolean;

  /**
   * Time-to-live: number of seconds (server-native) or a duration string.
   * 0 or omitted means no expiration.
   */
  ttl?: TDurationString | TDurationSec;

  /**
   * HTTP status code of the mocked response (default 200).
   */
  code?: number;

  /**
   * Response body (JSON, text, number, or boolean).
   */
  body?: string | number | boolean | unknown[] | { [key: string]: unknown };

  /**
   * Response headers to return.
   */
  headers?: Record<string, string | string[]>;

  /**
   * Local delay applied to the mocked sync response after matching.
   * Accepts integer milliseconds or a duration string ('500ms', '2s', '1m');
   * valid range 0..86400000 ms (24h). Overrides the server-wide --delay.
   */
  delay?: TDurationString | TDurationMs;

  /**
   * Drop the transport instead of writing a response. Valid for sync response
   * examples only, not for emission/interval examples.
   */
  drop?: TDropKind;
}

/**
 * Response data accepted by async reply examples. Reply delay and drop are
 * configured through the builder's `withDelay()`/`withDrop()` methods, so they
 * are omitted from reply response data. Passing defined `delay` or `drop`
 * properties at runtime is rejected with `OASMockValidationError`.
 */
export type IAsyncReplyResponse = Omit<IResponseData, 'delay' | 'drop'>;

/**
 * Conditions describing which incoming request a mock example matches.
 * May include extra keys (e.g. body, state, env) matching the server runtime expressions.
 */
export interface IRequestConditions {
  /**
   * Request path (including path parameters) to match.
   */
  path: string;

  /**
   * HTTP method to match (defaults to GET).
   */
  method?: TMethod;
  [key: string]: unknown;
}

/**
 * Client-based ledger of example IDs created through an SDK instance or scope.
 * Mutations are local only and never issue network requests.
 */
export interface IExampleIds extends Iterable<string> {
  /**
   * Number of tracked IDs.
   */
  readonly size: number;

  /**
   * Whether the given ID is currently tracked.
   */
  has(id: string): boolean;

  /**
   * Adds an ID to the local ledger without contacting the server.
   */
  add(id: string): this;

  /**
   * Removes an ID from the local ledger without contacting the server.
   * Returns true when the ID was tracked.
   */
  remove(id: string): boolean;

  /**
   * Forgets every tracked ID without contacting the server. Unlike
   * `MockSDK.clearExamples()`, this does not delete anything server-side.
   */
  reset(): void;
}

/**
 * Successful outcome of `MockSDK.clearExamples()`.
 * Explicit deletion errors reject with an `AggregateError` instead; failed IDs
 * remain tracked in the ledger for a later retry.
 */
export interface IExampleCleanupResult {
  /**
   * IDs deleted successfully, including already-absent (404) examples.
   */
  deleted: string[];
}

/**
 * Options for `MockSDK.clearExamples()`.
 * Explicit deletion errors reject with an `AggregateError` whose entries name
 * the example that failed.
 */
export interface IClearExamplesOptions {
  /**
   * Number of DELETE requests in each fixed-size batch. Default 8.
   * Deletions run in fixed-size batches, so a slow request delays the next
   * batch instead of being replaced by a fresh one.
   */
  batchSize?: number;

  /**
   * @deprecated Use `batchSize`. Deprecated alias for `batchSize`; specifying
   * both `batchSize` and `concurrency` rejects with `OASMockValidationError`.
   */
  concurrency?: number;

  /**
   * Per-delete timeout in milliseconds or as a duration string (e.g. '30s').
   * Default 30000 ms; maximum 2147483647 ms (the setTimeout-safe limit).
   */
  timeout?: TDurationString | TDurationMs;
}

/**
 * Method shown in request history: an HTTP verb or `async` for AsyncAPI exchanges.
 *
 * Intentionally wider than {@link TMethod} since v0.1.3; narrow or handle
 * `'async'` before using a history record as HTTP-only.
 */
export type THistoryMethod = (typeof HISTORY_METHODS)[number];

/**
 * Direction of an async exchange recorded in request history.
 */
export type THistoryDirection = (typeof HISTORY_DIRECTIONS)[number];

/**
 * A single request recorded by the mock server.
 */
export interface IRequestHistoryItem {
  /**
   * Sparse global live-event sequence anchored to request.accepted.
   */
  seq?: number;

  /**
   * Timestamp of the request, milliseconds since epoch.
   */
  ts?: number;

  /**
   * Full request URL.
   */
  url?: string;

  /**
   * HTTP method used for the request, or `async` for AsyncAPI exchanges.
   */
  method?: THistoryMethod;

  /**
   * Transport protocol (http, ws, or signalr).
   */
  protocol?: TProtocol;

  /**
   * Exchange direction (in for inbound, out for server pushes).
   */
  direction?: THistoryDirection;

  /**
   * Concrete request path with path parameters substituted.
   */
  resolvedPath?: string;

  /**
   * Recorded response status code; 0 when no response was recorded.
   */
  responseCode?: number;

  /**
   * Effective delay in milliseconds when a delay was applied.
   */
  delay?: number;

  /**
   * Request body, when present; `null` when the server recorded no body.
   */
  body?: string | number | boolean | unknown[] | { [key: string]: unknown } | null;

  /**
   * Request headers.
   */
  headers?: Record<string, string | string[]>;
}

/**
 * Options for filtering the mock server request history.
 */
export interface IGetRequestHistoryOptions {
  /**
   * Filter by the exact recorded path.
   */
  path?: string;

  /**
   * Filter by a glob against the resolved path (`*` matches any characters including `/`).
   */
  pathGlob?: string;

  /**
   * Filter by the resolved path prefix.
   */
  pathPrefix?: string;

  /**
   * Filter by HTTP method, or `async` for AsyncAPI exchanges.
   */
  method?: THistoryMethod;

  /**
   * Filter by transport protocol.
   */
  protocol?: TProtocol;

  /**
   * Filter by recorded response status code.
   */
  responseCode?: number;

  /**
   * Filter by a body field (JSON dotted path or form key after `body.`).
   */
  bodyFields?: Record<string, string>;

  /**
   * Filter by a raw request query field value.
   */
  queryFields?: Record<string, string>;

  /**
   * Sort by sequence; newest first when omitted.
   */
  order?: 'asc' | 'desc';

  /**
   * Exclusive sequence cursor. `order=asc` returns records with seq > fromSeq;
   * `order=desc` returns records with seq < fromSeq.
   */
  fromSeq?: number;

  /**
   * Maximum number of records to return (server default 1000).
   */
  limit?: number;

  /**
   * Pagination offset.
   */
  offset?: number;

  /**
   * Start of the time range: epoch-ms timestamp or a relative string like '-10s'.
   */
  since?: number | string;

  /**
   * End of the time range: epoch-ms timestamp or a relative string like '+2h'.
   */
  till?: number | string;
}

/**
 * Accepted forms for query params: URLSearchParams, string, record, or iterable of pairs.
 */
export type URLSearchParamsInit =
  | URLSearchParams
  | string
  | Record<string, string | readonly string[]>
  | Iterable<[string, string]>;

/**
 * Cookie name to value mapping.
 */
export type CookieRecord = Record<string, string>;

/**
 * Header name to value (or values) mapping.
 */
export type HeaderRecord = Record<string, string | string[]>;

/**
 * A state value operation understood by the management state API.
 * Plain values replace, `null` deletes, and operator objects apply an operation.
 * Operator objects may contain multiple operator keys; the server applies only
 * the highest-precedence present operator (`append` < `merge` < `increment` <
 * `value`) and ignores the other payloads and unknown extra keys. `increment`
 * accepts a finite number or a numeric string. Operator objects are validated
 * locally before the request is sent.
 */
export type TStateOperator = {
  value?: unknown;
  increment?: number | string;
  append?: unknown[];
  merge?: Record<string, unknown>;
};

/**
 * A value entry accepted by `state.set()`.
 * Operator objects (including co-present operator keys and extra keys) are
 * checked at runtime so malformed winning operator payloads fail before any
 * network request is made.
 */
export type TStateWriteValue =
  | TStateOperator
  | null
  | string
  | number
  | boolean
  | unknown[]
  | { [key: string]: unknown };

/**
 * Map of path-aware state keys to write operations.
 */
export type TStateValues = Record<string, TStateWriteValue>;

/**
 * One namespace's key-value state.
 */
export type TStateMap = Record<string, unknown>;

/**
 * Every state namespace keyed by namespace ('' is the empty namespace).
 */
export type TStateSnapshot = Record<string, TStateMap>;

/**
 * Management state API facade exposed as `sdk.state`.
 */
export interface IStateApi {
  list(): Promise<TStateSnapshot>;
  get(namespace?: string): Promise<TStateMap>;
  set(values: TStateValues, namespace?: string): Promise<void>;
  /**
   * Removes all keys from the given namespace (or the empty namespace when
   * omitted). Use clearAll() to clear every namespace.
   */
  clearNamespace(namespace?: string): Promise<void>;
  clearAll(): Promise<void>;
}

/**
 * Built-in event triggers and the wildcard sentinel for the async API.
 * Custom event names are passed as plain strings.
 */
export const SDKEvent = {
  CONNECT: 'connect',
  RECEIVE: 'receive',
  ANY: '*',
} as const;

export type SDKEvent = (typeof SDKEvent)[keyof typeof SDKEvent];

/**
 * A documented duration string such as '500ms', '2s', '1m', '1h', or '1d'.
 */
export type TDurationString = string;

/**
 * A duration expressed in milliseconds (delays, intervals, timeouts).
 */
export type TDurationMs = number;

/**
 * A duration expressed in seconds (ttl values).
 */
export type TDurationSec = number;

/**
 * Legacy union of duration strings and numeric durations.
 * Prefer context-specific types: TDurationString | TDurationMs for
 * delays/intervals/timeouts and TDurationString | TDurationSec for ttl.
 */
export type TDuration = TDurationString | TDurationMs | TDurationSec;

/**
 * AsyncAPI transport protocol used when targeting a channel.
 * 'signalr' targets a channel served by a SignalR hub.
 */
export type TAsyncProtocol = (typeof VALID_PROTOCOLS)[number];

/**
 * Conditions for an async example. Keys are full runtime-expression keys
 * (e.g. '{$event.name}', '{$connection.id}'); values are literal or JSON schemas.
 */
export type TAsyncConditions = Record<string, unknown>;

/**
 * Options accepted when registering an async example via push/pushOnce.
 * Unknown option keys reject locally with `OASMockValidationError`.
 * Emission/interval `drop` is not accepted; configure reply drops on the reply
 * builder via `onReply().withDrop()`.
 */
export interface IAsyncPushOptions {
  /**
   * Time-to-live: number of seconds (server-native) or a duration string.
   */
  ttl?: TDurationString | TDurationSec;
  /**
   * When true (default), the payload is validated against the channel schema.
   */
  validate?: boolean;
  /**
   * When true, the example is delivered only once then removed.
   */
  once?: boolean;
  /**
   * HTTP status code for the AsyncAPI response (integer 100..599; default 200).
   */
  code?: number;
  /**
   * Response headers; array values are joined with ', ' on the wire.
   */
  headers?: Record<string, string | string[]>;
}

/**
 * A mock example bound to an AsyncAPI channel trigger (event or interval).
 */
export interface IAsyncExample {
  /**
   * Adds match conditions (full runtime-expression keys) to the example.
   * Not allowed on interval examples.
   */
  withConditions(conditions: TAsyncConditions): this;
  /**
   * Registers the example and returns its ID.
   */
  push(payload: unknown, opts?: IAsyncPushOptions): Promise<string>;
}

/**
 * An event-driven async example builder.
 */
export interface IAsyncEventExample extends IAsyncExample {
  /**
   * Delays emission after the event fires (milliseconds or duration string).
   */
  withDelay(timer: TDurationString | TDurationMs): this;
  /**
   * Registers a one-shot event-driven example (removed after first delivery).
   */
  pushOnce(payload: unknown, opts?: Omit<IAsyncPushOptions, 'once'>): Promise<string>;
}

/**
 * A dynamic AsyncAPI reply example builder. Created via IAsyncChannel.onReply().
 * Conditions select a reply using reply contexts (request/message/channel),
 * optionally combined with connection conditions on WS/SignalR targets.
 * Omitting conditions registers an unconditional dynamic reply.
 */
export interface IAsyncReplyExample {
  /**
   * Adds reply match conditions (full runtime-expression keys).
   */
  withConditions(conditions: TAsyncConditions): this;
  /**
   * Delays the reply write after matching (milliseconds or duration string).
   */
  withDelay(timer: TDurationString | TDurationMs): this;
  /**
   * Drops the transport instead of writing a reply (reset or close).
   */
  withDrop(drop: TDropKind): this;
  /**
   * Registers the reply example and returns its ID.
   */
  respondWith(response: IAsyncReplyResponse): Promise<string>;
  /**
   * Registers a one-shot reply example (removed after first match).
   */
  respondWithOnce(response: IAsyncReplyResponse): Promise<string>;
}

/**
 * Parameters for registering an async (AsyncAPI) example directly through
 * `MockSDK.addAsyncExample()`.
 */
export interface IAsyncExampleRequest {
  channel: string;
  protocol?: TAsyncProtocol;
  conditions?: TAsyncConditions;
  interval?: TDurationMs;
  delay?: TDurationString | TDurationMs;
  code?: number;
  headers?: Record<string, string | string[]>;
  drop?: TDropKind;
  once?: boolean;
  ttl?: TDurationString | TDurationSec;
  validate?: boolean;
  payload: unknown;
  /**
   * Optional client-side trigger discriminator used to validate request
   * consistency before sending. It is not sent to the server. When omitted,
   * the trigger kind is inferred from `interval`/`conditions` as before.
   */
  kind?: 'event' | 'interval' | 'reply';
}

/**
 * Options for firing a named event.
 */
export interface IFireEventOptions {
  payload?: Record<string, unknown>;
  /**
   * Delivery delay in whole milliseconds (integer) or a duration string
   * (rounded to whole ms). Any non-negative delay is accepted (no 24h cap).
   */
  delay?: TDurationString | TDurationMs;
  /**
   * When true, the event broadcasts over all loaded schemas.
   */
  global?: boolean;
}

/**
 * Options for pushing a message to channel consumers.
 */
export interface IPushMessageOptions {
  /**
   * Target a specific consumer; omitted broadcasts to all.
   */
  connectionId?: string;
  payload?: unknown;
  /**
   * Delivery delay in whole milliseconds (integer) or a duration string
   * (rounded to whole ms). Any non-negative delay is accepted (no 24h cap).
   */
  delay?: TDurationString | TDurationMs;
}

/**
 * Options for force-disconnecting a consumer.
 */
export interface IDisconnectOptions {
  code?: number;
  reason?: string;
  /**
   * Simulate an abrupt network drop (no close frame).
   */
  abrupt?: boolean;
}

/**
 * Stream registration metadata for a connected SignalR/WebSocket consumer.
 */
export interface IConsumerStream {
  connectionId?: string;
  invocationId?: string;
  streamId?: string;
}

/**
 * A connected channel consumer with convenience actions backed by the SDK.
 * Returned by getList()/getConsumerList(); a point-in-time snapshot.
 */
export interface IConsumer {
  connectionId: string;
  channel: string;
  protocol: TConsumerProtocol;
  streams?: IConsumerStream[];
  /**
   * Concrete SignalR hub upgrade path (including per-account path-parameter
   * values such as an accountId segment). Present on signalr consumers,
   * absent on raw ws consumers.
   */
  path?: string;
  disconnect(options?: IDisconnectOptions): Promise<void>;
  push(payload: unknown): Promise<void>;
}

/**
 * Facade bound to an AsyncAPI channel address (prefix included).
 */
export interface IAsyncChannel {
  onEvent(event: SDKEvent | string): IAsyncEventExample;
  onInterval(timer: TDurationString | TDurationMs): IAsyncExample;
  onReply(): IAsyncReplyExample;
  /**
   * Instantly pushes a message to consumers of this channel. Options accept a
   * target connection and delivery delay; payload is the message to deliver.
   */
  push(payload: unknown, options?: Omit<IPushMessageOptions, 'payload'>): Promise<void>;
  getConsumerList(): Promise<IConsumer[]>;
}

/** Control frame acknowledging a management stream subscription (always first, no seq). */
export interface ISubscribedEnvelope {
  type: 'subscribed';
  ts?: number;
}

/** Management stream notification envelopes (GET /_mock/stream). */
export interface IEventEnvelope {
  type: 'event';
  ts?: number;
  seq?: number;
  event: {
    name?: string;
    schema?: string;
    global?: boolean;
    payload?: Record<string, unknown>;
  };
}

export interface IPushEnvelope {
  type: 'push';
  ts?: number;
  seq?: number;
  push: {
    channel?: string;
    connectionId?: string;
    payload?: Record<string, unknown>;
  };
}

export interface IConsumerEnvelope {
  type: 'consumer';
  ts?: number;
  seq?: number;
  consumer: {
    action?: 'connected' | 'disconnected';
    connectionId?: string;
    channel?: string;
    protocol?: TConsumerProtocol;
    path?: string;
    query?: Record<string, string[]>;
    headers?: Record<string, string[]>;
    streams?: IConsumerStream[];
    closeCode?: number;
    closeReason?: string;
  };
}

export interface IScheduleEnvelope {
  type: 'schedule';
  ts?: number;
  seq?: number;
  schedule: {
    action?: 'started' | 'stopped';
    exampleId?: string;
    channel?: string;
    interval?: number;
  };
}

export interface IRequestEnvelope {
  type: 'request';
  ts?: number;
  seq?: number;
  request: {
    action?: 'accepted';
    requestId?: string;
    connectionId?: string;
    protocol?: TProtocol;
    method?: string;
    path?: string;
    resolvedPath?: string;
    query?: string;
    headers?: Record<string, string>;
    body?: unknown;
    rawBody?: string;
  };
}

export interface IResponseEnvelope {
  type: 'response';
  ts?: number;
  seq?: number;
  response: {
    action?: 'sent';
    requestId?: string;
    statusCode?: number;
    headers?: Record<string, string>;
    body?: unknown;
    rawBody?: string;
    durationMs?: number;
    delayMs?: number;
  };
}

export interface IExampleEnvelope {
  type: 'example';
  ts?: number;
  seq?: number;
  example: {
    action?: 'picked';
    exampleId?: string;
    route?: string;
    channel?: string;
    protocol?: TProtocol;
    once?: boolean;
    consumed?: boolean;
    requestId?: string;
    connectionId?: string;
  };
}

export type IManageEnvelope =
  | ISubscribedEnvelope
  | IEventEnvelope
  | IPushEnvelope
  | IConsumerEnvelope
  | IScheduleEnvelope
  | IRequestEnvelope
  | IResponseEnvelope
  | IExampleEnvelope;

/** Envelope shape for each selectable management-stream envelope type. */
export interface IStreamEnvelopeMap {
  push: IPushEnvelope;
  consumer: IConsumerEnvelope;
  schedule: IScheduleEnvelope;
  request: IRequestEnvelope;
  response: IResponseEnvelope;
  example: IExampleEnvelope;
  subscribed: ISubscribedEnvelope;
}

/** Domain envelope types that can be selected by type (event envelopes are selected by name). */
export type TStreamHostType = (typeof STREAM_HOST_TYPES)[number];

/** Connect-time and client-side management stream filters. */
export interface IStreamFilters {
  /** Event-name globs (omit for all events). */
  events?: string | readonly string[];
  /** Channel-address globs (omit for all channels). */
  channels?: string | readonly string[];
  /** Canonical event-name globs (`type.action` or `type`); includes domain types. */
  types?: string | readonly string[];
  /** Request methods (ORed within the parameter). */
  methods?: string | readonly string[];
  /** Exact recorded/resolved paths. */
  paths?: string | readonly string[];
  /** Resolved-path globs (`*` wildcard). */
  pathGlobs?: string | readonly string[];
  /** Resolved-path prefixes. */
  pathPrefixes?: string | readonly string[];
  /** Transport protocols; validated before connecting. */
  protocols?: TProtocol | readonly TProtocol[];
  /** Response status codes (gates response envelopes only); validated before connecting. */
  responseCodes?: number | readonly number[];
  /** Body field equality filters (JSON dotted path or form key). */
  bodyFields?: Record<string, string | readonly string[]>;
  /** Raw request query field equality filters. */
  queryFields?: Record<string, string | readonly string[]>;
}

/** A WebSocket minimal surface used by the management stream (browser/Node compatible). */
export interface WebSocketLike {
  addEventListener(
    type: 'open' | 'message' | 'close' | 'error',
    listener: (event: unknown) => void
  ): void;
  close(code?: number, reason?: string): void;
}

/** Factory for the management stream WebSocket; injectable for tests/Node pre-22. */
export type TWebSocketFactory = (url: string) => WebSocketLike;

/**
 * Reason a management stream inbound frame was ignored as malformed.
 */
export type TStreamDebugReason = 'unsupported-data' | 'invalid-json' | 'invalid-envelope';

/**
 * Diagnostic record emitted when a malformed management stream frame is ignored.
 */
export interface IStreamDebugRecord {
  event: 'inbound-frame-ignored';
  reason: TStreamDebugReason;
  message: string;
  data?: unknown;
  error?: unknown;
}

/** Diagnostic hook invoked for ignored malformed management stream frames. */
export type TStreamDebugLogger = (record: IStreamDebugRecord) => void;

/** Optional construction options for MockSDK. */
export interface IMockSDKOptions {
  wsFactory?: TWebSocketFactory;

  /**
   * Custom fetch implementation used for the HTTP control API.
   * Defaults to the global `fetch`.
   */
  fetch?: typeof fetch;

  /**
   * When true (default), example IDs created through this instance are tracked
   * in `exampleIds` for later bulk cleanup. The ledger grows until IDs are
   * deleted or cleared; disable tracking for long-lived instances. Scopes
   * inherit this setting, except that `runInScope()` always creates its scope
   * with tracking enabled so the scenario's examples are cleaned up.
   */
  trackExamples?: boolean;

  /**
   * Called when the management stream fails (for example, a slow subscriber
   * closed with WebSocket code 1013) or a subscriber handler throws. Optional
   * diagnostic hook; exceptions thrown by the hook itself are ignored.
   */
  onStreamError?: (error: Error) => void;

  /**
   * Called when a malformed inbound management-stream frame is ignored.
   * The frame is dropped without interrupting delivery or reconnection.
   * Optional diagnostic hook; exceptions thrown by the hook itself are ignored.
   */
  onStreamDebug?: TStreamDebugLogger;
}

/** Removes a stream subscription. */
export type Unsubscribe = () => void;
