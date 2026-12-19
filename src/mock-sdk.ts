import { MockSDKAsyncChannel } from './async/mock-sdk-async-channel';
import { MockSDKConsumer } from './async/mock-sdk-consumer';
import { ManagementStream } from './async/mock-sdk-stream';
import type {
  ConsumersResponse,
  RequestHistoryItem as GeneratedRequestHistoryItem,
} from './client/generated/types.gen';
import type { HttpClient } from './client/http';
import { createHttpClient } from './client/http';
import {
  CONSUMER_PROTOCOL_SET,
  DEFAULT_ASYNC_PROTOCOL,
  HISTORY_DIRECTION_SET,
  HISTORY_METHOD_SET,
  VALID_PROTOCOL_SET,
} from './constants';
import {
  errorMessage,
  extractErrorReason,
  OASMockApiError,
  OASMockValidationError,
} from './errors';
import { toConditionKey } from './internal/condition-key';
import { resolveDeliveryDelayMs } from './internal/duration';
import { cleanupExamples, deletionError, resolveCleanupPlan } from './internal/example-cleanup';
import { ExampleIdStore } from './internal/example-id-store';
import {
  mapAsyncExampleToRequest,
  mapConditionsToAddExampleRequest,
  mapHistoryOptionsToGetRequestsData,
} from './internal/mappers';
import { validateStateValues } from './internal/state-values';
import { normalizeBaseUrl, normalizeStateNamespace } from './internal/url';
import { MockSDKRequest } from './mock-sdk-request';
import type {
  IAsyncChannel,
  IAsyncExampleRequest,
  IClearExamplesOptions,
  IConsumer,
  IDisconnectOptions,
  IEventEnvelope,
  IExampleCleanupResult,
  IExampleIds,
  IFireEventOptions,
  IGetRequestHistoryOptions,
  IManageEnvelope,
  IMockSDKOptions,
  IPushMessageOptions,
  IRequestConditions,
  IRequestHistoryItem,
  IResponseData,
  IStateApi,
  IStreamEnvelopeMap,
  IStreamFilters,
  TAsyncProtocol,
  TConsumerProtocol,
  THistoryDirection,
  THistoryMethod,
  TMethod,
  TProtocol,
  TStateMap,
  TStateSnapshot,
  TStateValues,
  TStreamDebugLogger,
  TWebSocketFactory,
  Unsubscribe,
  WebSocketLike,
} from './types';

const LEGACY_STREAM_TYPES = [
  'push',
  'consumer',
  'schedule',
] as const satisfies readonly (keyof IStreamEnvelopeMap)[];
type TLegacyStreamType = (typeof LEGACY_STREAM_TYPES)[number];
const LEGACY_STREAM_TYPE_SET = new Set<string>(LEGACY_STREAM_TYPES);

type TServerConsumer = NonNullable<ConsumersResponse['consumers']>[number];

function isLegacyStreamType(value: string): value is TLegacyStreamType {
  return LEGACY_STREAM_TYPE_SET.has(value);
}

function toStringList(value: string | readonly string[] | undefined): string[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? [...value] : [value as string];
}

function mergeList(value: string | readonly string[] | undefined, extra: string): string[] {
  return [...new Set([...toStringList(value), extra])];
}

function eventFilters(event: string, options?: Omit<IStreamFilters, 'types'>): IStreamFilters {
  return {
    ...options,
    events: mergeList(options?.events, event),
    types: ['event'],
  };
}

function typeFilters(kind: string, options?: Omit<IStreamFilters, 'types'>): IStreamFilters {
  return {
    ...options,
    types: [kind],
  };
}

/**
 * Shared transport and defaults used by an SDK instance and its scopes.
 */
interface IMockSDKContext {
  readonly baseUrl: string;
  readonly client: HttpClient;
  readonly fetch?: typeof fetch;
  readonly wsFactory: TWebSocketFactory;
  readonly trackExamples: boolean;
  readonly onStreamError?: (error: Error) => void;
  readonly onStreamDebug?: TStreamDebugLogger;
}

/**
 * Construction channel for scopes: carries a prebuilt context through the public
 * options object without exposing it on `IMockSDKOptions`.
 */
const INTERNAL_CONTEXT = Symbol('oasmock.internalContext');

type TContextOptions = IMockSDKOptions & { [INTERNAL_CONTEXT]: IMockSDKContext };

/**
 * Builds a fresh context for a root client.
 */
function buildContext(baseUrl: string, options?: IMockSDKOptions): IMockSDKContext {
  const fetchOption = options?.fetch;
  const client =
    fetchOption !== undefined
      ? createHttpClient(baseUrl, { fetch: fetchOption })
      : createHttpClient(baseUrl);

  return {
    baseUrl,
    client,
    ...(fetchOption !== undefined ? { fetch: fetchOption } : {}),
    wsFactory: options?.wsFactory ?? defaultWsFactory,
    trackExamples: options?.trackExamples !== false,
    ...(options?.onStreamError !== undefined ? { onStreamError: options.onStreamError } : {}),
    ...(options?.onStreamDebug !== undefined ? { onStreamDebug: options.onStreamDebug } : {}),
  };
}

function isOptionsObject(options: IMockSDKOptions | undefined): options is IMockSDKOptions {
  return typeof options === 'object' && options !== null && !Array.isArray(options);
}

function hasOwnOption(options: IMockSDKOptions | undefined, key: keyof IMockSDKOptions): boolean {
  return isOptionsObject(options) && Object.hasOwn(options, key);
}

function buildScopeClient(
  parent: IMockSDKContext,
  fetchOption: typeof fetch | undefined,
  replace: boolean
): HttpClient {
  if (!replace) return parent.client;
  return fetchOption !== undefined
    ? createHttpClient(parent.baseUrl, { fetch: fetchOption })
    : createHttpClient(parent.baseUrl);
}

function buildScopeContext(parent: IMockSDKContext, options?: IMockSDKOptions): IMockSDKContext {
  const ownFetch = hasOwnOption(options, 'fetch');
  const fetchOption = ownFetch ? options?.fetch : parent.fetch;
  const client = buildScopeClient(parent, fetchOption, ownFetch && fetchOption !== parent.fetch);
  const onStreamError = hasOwnOption(options, 'onStreamError')
    ? options?.onStreamError
    : parent.onStreamError;
  const onStreamDebug = hasOwnOption(options, 'onStreamDebug')
    ? options?.onStreamDebug
    : parent.onStreamDebug;

  return {
    baseUrl: parent.baseUrl,
    client,
    ...(fetchOption !== undefined ? { fetch: fetchOption } : {}),
    wsFactory: options?.wsFactory ?? parent.wsFactory,
    trackExamples: options?.trackExamples ?? parent.trackExamples,
    ...(onStreamError !== undefined ? { onStreamError } : {}),
    ...(onStreamDebug !== undefined ? { onStreamDebug } : {}),
  };
}

/**
 * Narrows options to the internal context carrier when a scope supplies one.
 */
function hasInternalContext(options: IMockSDKOptions | undefined): options is TContextOptions {
  return isOptionsObject(options) && INTERNAL_CONTEXT in options;
}

/**
 * Attaches a shared context to the options passed to a scope constructor.
 */
function withInternalContext(context: IMockSDKContext): TContextOptions {
  return { [INTERNAL_CONTEXT]: context };
}

/**
 * Builds the management-stream WebSocket URL from a base URL.
 */
function buildStreamUrl(baseUrl: string): string {
  return `${normalizeBaseUrl(baseUrl).replace(/^http/, 'ws')}/stream`;
}

/**
 * Treats 2xx and already-absent (404) examples as successfully deleted.
 */
function isDeleteSuccess(status: number | undefined): boolean {
  return status === 404 || (status !== undefined && status >= 200 && status < 300);
}

/**
 * Success predicate shared by action endpoints: a missing response or an
 * explicit `success: false` is a failure; data-only responses succeed.
 */
function isSuccessResponse(response: { success?: boolean } | null | undefined): boolean {
  return response !== null && response !== undefined && response.success !== false;
}

/**
 * Describes a failed delete using its status, or the transport reason when no
 * status was received.
 */
function deleteFailureDetail(status: number | undefined, error: unknown): string {
  if (status !== undefined) return ` (status ${status})`;
  const reason = extractErrorReason(error);
  return reason === undefined ? ' (status unknown)' : `: ${reason}`;
}

function parseHistoryMethod(value: unknown, item: GeneratedRequestHistoryItem): THistoryMethod {
  if (typeof value !== 'string' || !HISTORY_METHOD_SET.has(value)) {
    throw new OASMockApiError(`Invalid request history method: ${String(value)}`, undefined, item);
  }
  return value as THistoryMethod;
}

function parseHistoryProtocol(value: unknown, item: GeneratedRequestHistoryItem): TProtocol {
  if (typeof value !== 'string' || !VALID_PROTOCOL_SET.has(value)) {
    throw new OASMockApiError(
      `Invalid request history protocol: ${String(value)}`,
      undefined,
      item
    );
  }
  return value as TProtocol;
}

function parseHistoryDirection(
  value: unknown,
  item: GeneratedRequestHistoryItem
): THistoryDirection {
  if (typeof value !== 'string' || !HISTORY_DIRECTION_SET.has(value)) {
    throw new OASMockApiError(
      `Invalid request history direction: ${String(value)}`,
      undefined,
      item
    );
  }
  return value as THistoryDirection;
}

function mapHistoryItem(item: GeneratedRequestHistoryItem): IRequestHistoryItem {
  const historyItem: IRequestHistoryItem = {};
  if (item.seq !== undefined) historyItem.seq = item.seq;
  if (item.ts !== undefined) historyItem.ts = item.ts;
  if (item.url !== undefined) historyItem.url = item.url;
  if (item.method !== undefined) {
    historyItem.method = parseHistoryMethod(item.method, item);
  }
  if (item.protocol !== undefined) {
    historyItem.protocol = parseHistoryProtocol(item.protocol, item);
  }
  if (item.direction !== undefined) {
    historyItem.direction = parseHistoryDirection(item.direction, item);
  }
  if (item.resolvedPath !== undefined) historyItem.resolvedPath = item.resolvedPath;
  if (item.responseCode !== undefined) historyItem.responseCode = item.responseCode;
  if (item.delay !== undefined) historyItem.delay = item.delay;
  if (item.body !== undefined) historyItem.body = item.body;
  if (item.headers !== undefined) {
    historyItem.headers = item.headers;
  }
  return historyItem;
}

function parseConsumerRecord(item: unknown): TServerConsumer {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    throw new OASMockApiError('Malformed consumer record: expected an object', undefined, item);
  }
  return item as TServerConsumer;
}

function requireConsumerField(
  value: unknown,
  field: 'connectionId' | 'channel',
  item: TServerConsumer
): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new OASMockApiError(
      `Malformed consumer record: ${field} must be a non-empty string`,
      undefined,
      item
    );
  }
  return value;
}

function requireConsumerProtocol(value: unknown, item: TServerConsumer): TConsumerProtocol {
  if (typeof value !== 'string' || !CONSUMER_PROTOCOL_SET.has(value)) {
    throw new OASMockApiError(
      'Malformed consumer record: protocol must be "ws" or "signalr"',
      undefined,
      item
    );
  }
  return value as TConsumerProtocol;
}

function mapServerConsumer(sdk: MockSDK, item: TServerConsumer): IConsumer {
  const record = parseConsumerRecord(item);
  const connectionId = requireConsumerField(record.connectionId, 'connectionId', record);
  const channel = requireConsumerField(record.channel, 'channel', record);
  const protocol = requireConsumerProtocol(record.protocol, record);
  return new MockSDKConsumer(sdk, connectionId, channel, protocol, record.streams, record.path);
}

/**
 * Default WebSocket factory: uses the global WebSocket (browser/Node 22+).
 */
function defaultWsFactory(url: string): WebSocketLike {
  if (typeof WebSocket === 'undefined') {
    throw new Error('WebSocket is not available; provide a wsFactory option to MockSDK');
  }
  return new WebSocket(url) as WebSocketLike;
}

/**
 * Entry point of the SDK: talks to an OASMock server over its HTTP control API
 * and lets you register mock examples, inspect request history, drive async
 * (AsyncAPI) targets, and subscribe to the management stream.
 */
export class MockSDK {
  private readonly context: IMockSDKContext;
  private readonly examples: ExampleIdStore;
  private stream?: ManagementStream;

  /**
   * Creates a client bound to the OASMock server at `baseUrl`.
   */
  constructor(baseUrl: string, options?: IMockSDKOptions) {
    this.context = hasInternalContext(options)
      ? options[INTERNAL_CONTEXT]
      : buildContext(baseUrl, options);
    this.examples = new ExampleIdStore();
  }

  private get client(): HttpClient {
    return this.context.client;
  }

  private get baseUrl(): string {
    return this.context.baseUrl;
  }

  private get wsFactory(): TWebSocketFactory {
    return this.context.wsFactory;
  }

  private get trackExamples(): boolean {
    return this.context.trackExamples;
  }

  /**
   * Client-based ledger of example IDs created through this instance or scope.
   * Mutations are local only and never issue network requests.
   */
  get exampleIds(): IExampleIds {
    return this.examples;
  }

  /**
   * Closes every management stream socket opened by this instance. Safe to
   * call repeatedly and to subscribe again afterward.
   */
  close(): void {
    this.stream?.close();
  }

  /**
   * Releases management stream resources. Alias for close().
   */
  dispose(): void {
    this.close();
  }

  /**
   * Creates a client-based ledger isolation scope sharing this instance's
   * context. The scope has its own example ledger, so `clearExamples()` on it
   * never affects examples created through this instance or sibling scopes.
   * Server-side mock state is still shared.
   *
   * Always returns a base `MockSDK` (not `this`): a subclass that must return a
   * scope of its own type overrides `createScopeInstance()` and calls
   * `this.buildScope(MySDK, options)` (or overrides `createScope()` directly).
   */
  createScope(options?: IMockSDKOptions): MockSDK {
    return this.createScopeInstance(options);
  }

  /**
   * Builds the scope as a base `MockSDK` over this instance's shared context.
   * Override this hook when a subclass must return a scope of its own type,
   * for example `return this.buildScope(MySDK, options);`.
   */
  protected createScopeInstance(options?: IMockSDKOptions): MockSDK {
    return this.buildScope(MockSDK, options);
  }

  /**
   * Runs a scenario inside a fresh scope, always clearing scoped examples and
   * closing scoped management streams afterwards. Returns the scenario result.
   * When both the scenario and cleanup fail, rejects with an `AggregateError`
   * containing both errors.
   */
  async runInScope<T>(scenario: (scope: MockSDK) => Promise<T> | T): Promise<T> {
    const scope = this.createScope();
    let result: T | undefined;
    let scenarioError: unknown;
    let hasScenarioError = false;

    try {
      result = await scenario(scope);
    } catch (error) {
      scenarioError = error;
      hasScenarioError = true;
    }

    const cleanupErrors: unknown[] = [];
    try {
      await scope.clearExamples();
    } catch (error) {
      cleanupErrors.push(error);
    }
    try {
      scope.close();
    } catch (error) {
      cleanupErrors.push(error);
    }

    if (hasScenarioError && cleanupErrors.length > 0) {
      throw new AggregateError(
        [scenarioError, ...cleanupErrors],
        'runInScope failed: scenario and cleanup errors'
      );
    }
    if (hasScenarioError) throw scenarioError;
    if (cleanupErrors.length === 1) throw cleanupErrors[0];
    if (cleanupErrors.length > 1) {
      throw new AggregateError(cleanupErrors, 'runInScope cleanup failed');
    }
    return result as T;
  }

  /**
   * Builds a scope client of the given class over a context inherited from
   * this instance. External subclasses override `createScopeInstance()` and
   * call this helper to preserve their scope type while sharing transport and
   * isolating example ledgers.
   */
  protected buildScope<T extends MockSDK>(
    ScopeType: new (baseUrl: string, options?: IMockSDKOptions) => T,
    options?: IMockSDKOptions
  ): T {
    const context = buildScopeContext(this.context, options);
    return new ScopeType(context.baseUrl, withInternalContext(context));
  }

  /**
   * Starts a new mock definition for the given path (and optionally method).
   * Chain `withHeaders`/`withSearchParams`/`withCookies` and finish it with
   * `respondWith` or `respondWithOnce`.
   */
  onRequest(path: string, method?: TMethod): MockSDKRequest {
    return new MockSDKRequest(this, { path, method });
  }

  /**
   * Binds to an AsyncAPI channel (address includes the schema prefix).
   */
  asyncChannel(address: string, protocol: TAsyncProtocol = DEFAULT_ASYNC_PROTOCOL): IAsyncChannel {
    return new MockSDKAsyncChannel(this, address, protocol);
  }

  /**
   * Facade for querying and disconnecting connected consumers across channels.
   */
  readonly asyncConsumers: {
    getList: () => Promise<IConsumer[]>;
    disconnect: (connectionId: string, options?: IDisconnectOptions) => Promise<void>;
  } = {
    getList: () => this.getConsumerList(),
    disconnect: (connectionId, options) => this.disconnectConsumer(connectionId, options),
  };

  /**
   * Management state API facade: read/write/clear runtime-expression state,
   * optionally scoped to a schema-prefix namespace.
   */
  readonly state: IStateApi = {
    list: () => this.listState(),
    get: (namespace) => this.getState(namespace),
    set: (values, namespace) => this.setState(values, namespace),
    clearNamespace: (namespace) => this.clearState(namespace),
    clearAll: () => this.clearAllState(),
  };

  /**
   * Lists every state namespace and its values.
   */
  private async listState(): Promise<TStateSnapshot> {
    const response = await this.client.listState();
    return (response?.data as TStateSnapshot | undefined) ?? {};
  }

  /**
   * Reads one namespace's state. Omitted/empty namespace addresses the empty
   * namespace; trailing slashes are trimmed while a leading slash is preserved
   * as part of the raw schema prefix (e.g. `/v1`).
   */
  private async getState(namespace?: string): Promise<TStateMap> {
    const normalized = normalizeStateNamespace(namespace);
    const response = await this.client.getStateNamespace(normalized);
    return (response?.data as TStateMap | undefined) ?? {};
  }

  /**
   * Writes values to one namespace (or the empty namespace when omitted).
   */
  private async setState(values: TStateValues, namespace?: string): Promise<void> {
    validateStateValues(values);
    const normalized = normalizeStateNamespace(namespace);
    const response = await this.client.setStateValues(normalized, values);
    if (!isSuccessResponse(response)) {
      throw new OASMockApiError('Failed to set state', undefined, response);
    }
  }

  /**
   * Clears one namespace's state (or the empty namespace when omitted).
   * Use clearAllState() to clear every namespace.
   */
  private async clearState(namespace?: string): Promise<void> {
    const normalized = normalizeStateNamespace(namespace);
    const response = await this.client.clearStateNamespace(normalized);
    if (!isSuccessResponse(response)) {
      throw new OASMockApiError(
        `Failed to clear state namespace: ${namespace ?? ''}`,
        undefined,
        response
      );
    }
  }

  /**
   * Removes every state namespace and key.
   */
  private async clearAllState(): Promise<void> {
    const response = await this.client.clearAllState();
    if (!isSuccessResponse(response)) {
      throw new OASMockApiError('Failed to clear all state', undefined, response);
    }
  }

  /**
   * Registers a mock example for the given request conditions and response data.
   * Returns the unique ID of the created example.
   */
  async setExample(conditions: IRequestConditions, responseData: IResponseData): Promise<string> {
    return this.addExample(mapConditionsToAddExampleRequest(conditions, responseData));
  }

  /**
   * Registers an async (AsyncAPI) example from builder parameters.
   */
  async addAsyncExample(params: IAsyncExampleRequest): Promise<string> {
    return this.addExample(mapAsyncExampleToRequest(params));
  }

  /**
   * Removes a dynamic example, cancelling any recurring delivery, and untracks
   * the ID on success or 404.
   */
  async deleteExample(exampleId: string): Promise<void> {
    await this.deleteRemoteExample(exampleId);
    this.examples.remove(exampleId);
  }

  /**
   * Deletes every example snapshotted from this client's ledger in bounded
   * concurrent batches. A 404 counts as success. Successfully deleted IDs leave
   * the ledger; failed IDs stay tracked for a later retry, as do IDs added while
   * cleanup is in flight. If any explicit deletion error occurs (neither 2xx nor
   * 404), the returned promise rejects with an AggregateError after the remaining
   * attempts settle; every entry is an OASMockApiError naming the example it
   * belongs to and carrying its `exampleId`.
   */
  async clearExamples(options: IClearExamplesOptions = {}): Promise<IExampleCleanupResult> {
    const plan = resolveCleanupPlan(options);
    const snapshot = [...this.examples];
    const outcome = await cleanupExamples(
      snapshot,
      (id, signal) => this.deleteRemoteExample(id, signal),
      plan
    );

    for (const id of outcome.deleted) {
      this.examples.remove(id);
    }

    if (outcome.failures.length > 0) {
      throw new AggregateError(
        outcome.failures.map((failure) => failure.error),
        `Failed to delete ${outcome.failures.length} example(s)`
      );
    }

    return { deleted: outcome.deleted };
  }

  /**
   * Deletes one example on the server. Success is decided by the HTTP status
   * alone: 2xx and 404 count, everything else throws. Every thrown error names
   * the example so bulk cleanup can attribute failures.
   */
  private async deleteRemoteExample(exampleId: string, signal?: AbortSignal): Promise<void> {
    if (!exampleId) {
      throw new OASMockValidationError('Example ID is required');
    }

    let response: Awaited<ReturnType<HttpClient['deleteExample']>>;
    try {
      response = await this.client.deleteExample(exampleId, signal);
    } catch (cause) {
      throw deletionError(exampleId, `: ${errorMessage(cause)}`, cause);
    }

    if (!isDeleteSuccess(response.status)) {
      throw deletionError(
        exampleId,
        deleteFailureDetail(response.status, response.error),
        response.error,
        response.status,
        response.error
      );
    }
  }

  /**
   * Fires a named event, broadcasting it over all loaded schemas by default.
   */
  async fireEvent(name: string, options: IFireEventOptions = {}): Promise<void> {
    if (!name) {
      throw new OASMockValidationError('Event name is required');
    }
    const response = await this.client.fireEvent({
      name,
      ...(options.payload !== undefined ? { payload: options.payload } : {}),
      ...(options.delay !== undefined ? { delay: resolveDeliveryDelayMs(options.delay) } : {}),
      ...(options.global !== undefined ? { global: options.global } : { global: true }),
    });
    if (!isSuccessResponse(response)) {
      throw new OASMockApiError('Failed to fire event', undefined, response);
    }
  }

  /**
   * Pushes a message to channel consumers (targeted or broadcast).
   */
  async pushToChannel(channel: string, options: IPushMessageOptions = {}): Promise<void> {
    if (!channel) {
      throw new OASMockValidationError('Channel is required');
    }
    const response = await this.client.postMessage({
      channel,
      ...(options.connectionId !== undefined ? { connectionId: options.connectionId } : {}),
      ...(options.payload !== undefined
        ? { payload: options.payload as Parameters<HttpClient['postMessage']>[0]['payload'] }
        : {}),
      ...(options.delay !== undefined ? { delay: resolveDeliveryDelayMs(options.delay) } : {}),
    });
    if (!isSuccessResponse(response)) {
      throw new OASMockApiError('Failed to push message', undefined, response);
    }
  }

  /**
   * Lists the currently connected consumers, optionally filtered by channel.
   */
  async getConsumerList(channel?: string): Promise<IConsumer[]> {
    const response = await this.client.listConsumers(channel);
    return (response?.consumers ?? []).map((item) => mapServerConsumer(this, item));
  }

  /**
   * Force-disconnects a consumer, with optional close control.
   */
  async disconnectConsumer(connectionId: string, options: IDisconnectOptions = {}): Promise<void> {
    if (!connectionId) {
      throw new OASMockValidationError('Connection ID is required');
    }
    const query = {
      ...(options.code !== undefined ? { code: options.code } : {}),
      ...(options.reason !== undefined ? { reason: options.reason } : {}),
      ...(options.abrupt !== undefined ? { abrupt: options.abrupt } : {}),
    };
    const response = await this.client.disconnectConsumer(
      connectionId,
      Object.keys(query).length > 0 ? query : undefined
    );
    if (!isSuccessResponse(response)) {
      throw new OASMockApiError(
        `Failed to disconnect consumer: ${connectionId}`,
        undefined,
        response
      );
    }
  }

  /**
   * Subscribes to `event` envelopes by event name. Returns an unsubscribe fn.
   */
  onEvent(
    event: string,
    handler: (envelope: IEventEnvelope) => void,
    options?: Omit<IStreamFilters, 'types'>
  ): Unsubscribe {
    return this.getStream().subscribe(
      eventFilters(event, options),
      handler as Parameters<ManagementStream['subscribe']>[1]
    );
  }

  /**
   * Subscribes to envelopes of a domain or control type
   * (`push`, `consumer`, `schedule`, `request`, `response`, `example`, `subscribed`).
   * Returns an unsubscribe fn.
   */
  onType<K extends keyof IStreamEnvelopeMap>(
    kind: K,
    handler: (envelope: IStreamEnvelopeMap[K]) => void,
    options?: Omit<IStreamFilters, 'types'>
  ): Unsubscribe {
    return this.getStream().subscribe(
      typeFilters(kind, options),
      handler as Parameters<ManagementStream['subscribe']>[1]
    );
  }

  /**
   * Legacy compatibility alias for `'push'`, `'consumer'`, and `'schedule'`.
   *
   * @deprecated Use onType(...) instead.
   */
  on<K extends TLegacyStreamType>(
    kind: K,
    handler: (envelope: IStreamEnvelopeMap[K]) => void,
    options?: Omit<IStreamFilters, 'types'>
  ): Unsubscribe;
  /**
   * Subscribes to `event` envelopes by event name. Any string outside the
   * legacy aliases is an event name.
   */
  on<E extends string>(
    event: E extends TLegacyStreamType ? never : E,
    handler: (envelope: IEventEnvelope) => void,
    options?: Omit<IStreamFilters, 'types'>
  ): Unsubscribe;
  /**
   * Subscribes with a filter object narrowed to a single envelope type (scalar
   * or one-element readonly array), inferring the matching envelope shape.
   */
  on<K extends keyof IStreamEnvelopeMap>(
    filters: IStreamFilters & { types: K | readonly [K] },
    handler: (envelope: IStreamEnvelopeMap[K]) => void
  ): Unsubscribe;
  /**
   * Subscribes with a full filter object (e.g. `{ types: ['request', 'response'] }`).
   */
  on(filters: IStreamFilters, handler: (envelope: IManageEnvelope) => void): Unsubscribe;
  on(
    selectorOrFilters: string | IStreamFilters,
    handler: (envelope: never) => void,
    options?: Omit<IStreamFilters, 'types'>
  ): Unsubscribe {
    if (typeof selectorOrFilters !== 'string') {
      return this.getStream().subscribe(
        selectorOrFilters,
        handler as Parameters<ManagementStream['subscribe']>[1]
      );
    }

    if (isLegacyStreamType(selectorOrFilters)) {
      return this.onType(
        selectorOrFilters,
        handler as (envelope: IStreamEnvelopeMap[TLegacyStreamType]) => void,
        options
      );
    }

    return this.onEvent(selectorOrFilters, handler as (envelope: IEventEnvelope) => void, options);
  }

  /**
   * Lazily creates the management stream (socket opens on first subscription).
   */
  private getStream(): ManagementStream {
    if (!this.stream) {
      this.stream = new ManagementStream(
        buildStreamUrl(this.baseUrl),
        this.wsFactory,
        this.context.onStreamError,
        this.context.onStreamDebug
      );
    }
    return this.stream;
  }

  /**
   * Shares the success/ID validation across sync and async example creation.
   */
  private async addExample(request: Parameters<HttpClient['createExample']>[0]): Promise<string> {
    const response = await this.client.createExample(request);

    if (!isSuccessResponse(response)) {
      throw new OASMockApiError(
        `Failed to set example: ${response?.message ?? 'Unknown error'}`,
        undefined,
        response
      );
    }

    if (!response?.id) {
      throw new OASMockApiError('Example created but no ID returned', undefined, response);
    }

    if (this.trackExamples) {
      this.examples.add(response.id);
    }

    return response.id;
  }

  /**
   * Fetches the history of requests received by the mock server, optionally
   * filtered by path, method, or time range.
   */
  async getRequestList(options?: IGetRequestHistoryOptions): Promise<IRequestHistoryItem[]> {
    const query = mapHistoryOptionsToGetRequestsData(options);
    const response = await this.client.getRequests(query);
    const items = response?.data ?? [];

    return items.map(mapHistoryItem);
  }

  /**
   * Returns the most recent request matching the given history options, if any.
   * Always orders newest-first regardless of options.order. `options.offset` is
   * ignored because this method always requests the single newest match.
   */
  async getLastRequest(
    options?: IGetRequestHistoryOptions
  ): Promise<IRequestHistoryItem | undefined> {
    const rest = { ...options };
    delete rest.offset;
    const requests = await this.getRequestList({ ...rest, order: 'desc', limit: 1 });
    return requests[0];
  }

  /**
   * Builds a runtime-expression condition key (e.g. `{$request.query.foo}`,
   * `{$event.name}`) from a condition type and value. Throws for unsupported
   * condition types.
   */
  static toConditionKey(type: string, value: string): string {
    return toConditionKey(type, value);
  }
}
