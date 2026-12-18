import type { RequestHistoryItem as GeneratedRequestHistoryItem } from './client/generated/types.gen';
import type { HttpClient } from './client/http';
import { createHttpClient } from './client/http';
import {
  CONDITION_KEY_PREFIXES,
  type ConditionType,
  DEFAULT_ASYNC_PROTOCOL,
  PREFIXED_CONDITION_TYPES,
  VALID_CONDITION_TYPES,
} from './constants';
import { assertValidTtl, resolveDelayMs } from './internal/duration';
import {
  cleanupExamples,
  deletionError,
  errorMessage,
  resolveCleanupPlan,
} from './internal/example-cleanup';
import { ExampleIdStore } from './internal/example-id-store';
import {
  mapAsyncExampleToRequest,
  mapConditionsToAddExampleRequest,
  mapHistoryOptionsToGetRequestsData,
} from './internal/mappers';
import { normalizeBaseUrl, normalizeStateNamespace } from './internal/url';
import { MockSDKAsyncChannel } from './mock-sdk-async-channel';
import { MockSDKConsumer } from './mock-sdk-consumer';
import { MockSDKRequest } from './mock-sdk-request';
import { ManagementStream } from './mock-sdk-stream';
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
  THistoryMethod,
  TMethod,
  TProtocol,
  TStateMap,
  TStateSnapshot,
  TStateValues,
  TWebSocketFactory,
  Unsubscribe,
  WebSocketLike,
} from './types';

const PREFIXED_CONDITION_KEY = new Set<string>(PREFIXED_CONDITION_TYPES);

const LEGACY_STREAM_TYPES = [
  'push',
  'consumer',
  'schedule',
] as const satisfies readonly (keyof IStreamEnvelopeMap)[];
type TLegacyStreamType = (typeof LEGACY_STREAM_TYPES)[number];
const LEGACY_STREAM_TYPE_SET = new Set<string>(LEGACY_STREAM_TYPES);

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

function eventFilters(event: string, options?: IStreamFilters): IStreamFilters {
  return {
    ...options,
    events: mergeList(options?.events, event),
    types: options?.types !== undefined ? mergeList(options.types, 'event') : ['event'],
  };
}

function typeFilters(kind: string, options?: IStreamFilters): IStreamFilters {
  return {
    ...options,
    types: mergeList(options?.types, kind),
  };
}

/**
 * Shared transport and defaults used by an SDK instance and its scopes.
 */
interface IMockSDKContext {
  readonly baseUrl: string;
  readonly client: HttpClient;
  readonly wsFactory: TWebSocketFactory;
  readonly trackExamples: boolean;
  readonly onStreamError?: (error: Error) => void;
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
  return {
    baseUrl,
    client: createHttpClient(baseUrl),
    wsFactory: options?.wsFactory ?? defaultWsFactory,
    trackExamples: options?.trackExamples !== false,
    ...(options?.onStreamError ? { onStreamError: options.onStreamError } : {}),
  };
}

/**
 * Narrows options to the internal context carrier when a scope supplies one.
 */
function hasInternalContext(options: IMockSDKOptions | undefined): options is TContextOptions {
  return options !== undefined && INTERNAL_CONTEXT in options;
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
   * Creates a client-based ledger isolation scope sharing this instance's
   * context. The scope has its own example ledger, so `clearExamples()` on it
   * never affects examples created through this instance or sibling scopes.
   * Server-side mock state is still shared.
   *
   * Always returns a base `MockSDK` (not `this`): a subclass that must return a
   * scope of its own type overrides `createScopeInstance()`.
   */
  createScope(options?: IMockSDKOptions): MockSDK {
    return this.createScopeInstance(options);
  }

  /**
   * Builds the scope as a base `MockSDK` over this instance's shared context.
   * Override this hook when a subclass must return a scope of its own type.
   */
  protected createScopeInstance(options?: IMockSDKOptions): MockSDK {
    const context: IMockSDKContext = {
      baseUrl: this.baseUrl,
      client: this.client,
      wsFactory: options?.wsFactory ?? this.wsFactory,
      trackExamples: options?.trackExamples ?? this.trackExamples,
      ...((options?.onStreamError ?? this.context.onStreamError)
        ? { onStreamError: options?.onStreamError ?? this.context.onStreamError }
        : {}),
    };

    return new MockSDK(context.baseUrl, withInternalContext(context));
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
    clear: (namespace) => this.clearState(namespace),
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
    const normalized = normalizeStateNamespace(namespace);
    const response = await this.client.setStateValues(normalized, values);
    if (response?.success === false) {
      throw new Error('Failed to set state');
    }
  }

  /**
   * Clears one namespace's state (or the empty namespace when omitted).
   * Use clearAllState() to clear every namespace.
   */
  private async clearState(namespace?: string): Promise<void> {
    const normalized = normalizeStateNamespace(namespace);
    const response = await this.client.clearStateNamespace(normalized);
    if (response?.success === false) {
      throw new Error(`Failed to clear state namespace: ${namespace ?? ''}`);
    }
  }

  /**
   * Removes every state namespace and key.
   */
  private async clearAllState(): Promise<void> {
    const response = await this.client.clearAllState();
    if (response?.success === false) {
      throw new Error('Failed to clear all state');
    }
  }

  /**
   * Registers a mock example for the given request conditions and response data.
   * Returns the unique ID of the created example.
   */
  async setExample(conditions: IRequestConditions, responseData: IResponseData): Promise<string> {
    assertValidTtl(responseData.ttl);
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
   * attempts settle; every entry names the example it belongs to.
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
      throw new Error('Example ID is required');
    }

    let response: Awaited<ReturnType<HttpClient['deleteExample']>>;
    try {
      response = await this.client.deleteExample(exampleId, signal);
    } catch (cause) {
      throw deletionError(exampleId, `: ${errorMessage(cause)}`, cause);
    }

    if (!isDeleteSuccess(response.status)) {
      throw deletionError(exampleId, ` (status ${response.status ?? 'unknown'})`, response.error);
    }
  }

  /**
   * Fires a named event, broadcasting it over all loaded schemas by default.
   */
  async fireEvent(name: string, options: IFireEventOptions = {}): Promise<void> {
    if (!name) {
      throw new Error('Event name is required');
    }
    const response = await this.client.fireEvent({
      name,
      ...(options.payload !== undefined ? { payload: options.payload } : {}),
      ...(options.delay !== undefined ? { delay: resolveDelayMs(options.delay) } : {}),
      ...(options.global !== undefined ? { global: options.global } : { global: true }),
    });
    if (!response?.success) {
      throw new Error(`Failed to fire event: ${response?.name ?? 'Unknown error'}`);
    }
  }

  /**
   * Pushes a message to channel consumers (targeted or broadcast).
   */
  async pushToChannel(channel: string, options: IPushMessageOptions = {}): Promise<void> {
    if (!channel) {
      throw new Error('Channel is required');
    }
    const response = await this.client.postMessage({
      channel,
      ...(options.connectionId !== undefined ? { connectionId: options.connectionId } : {}),
      ...(options.payload !== undefined
        ? { payload: options.payload as Parameters<HttpClient['postMessage']>[0]['payload'] }
        : {}),
      ...(options.delay !== undefined ? { delay: resolveDelayMs(options.delay) } : {}),
    });
    if (!response?.success) {
      throw new Error('Failed to push message');
    }
  }

  /**
   * Lists the currently connected consumers, optionally filtered by channel.
   */
  async getConsumerList(channel?: string): Promise<IConsumer[]> {
    const response = await this.client.listConsumers(channel);
    return (response?.consumers ?? []).map(
      (item) =>
        new MockSDKConsumer(
          this,
          item.connectionId ?? '',
          item.channel ?? '',
          item.protocol ?? 'ws',
          item.streams,
          item.path
        )
    );
  }

  /**
   * Force-disconnects a consumer, with optional close control.
   */
  async disconnectConsumer(connectionId: string, options: IDisconnectOptions = {}): Promise<void> {
    if (!connectionId) {
      throw new Error('Connection ID is required');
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
    if (!response?.success) {
      throw new Error(`Failed to disconnect consumer: ${connectionId}`);
    }
  }

  /**
   * Subscribes to `event` envelopes by event name. Returns an unsubscribe fn.
   */
  onEvent(
    event: string,
    handler: (envelope: IEventEnvelope) => void,
    options?: IStreamFilters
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
    options?: IStreamFilters
  ): Unsubscribe {
    return this.getStream().subscribe(
      typeFilters(kind, options),
      handler as Parameters<ManagementStream['subscribe']>[1]
    );
  }

  /**
   * Legacy compatibility alias for `'push'`, `'consumer'`, and `'schedule'`.
   */
  on<K extends TLegacyStreamType>(
    kind: K,
    handler: (envelope: IStreamEnvelopeMap[K]) => void,
    options?: IStreamFilters
  ): Unsubscribe;
  /**
   * Subscribes to `event` envelopes by event name. Any string outside the
   * legacy aliases is an event name.
   */
  on<E extends string>(
    event: E extends TLegacyStreamType ? never : E,
    handler: (envelope: IEventEnvelope) => void,
    options?: IStreamFilters
  ): Unsubscribe;
  /**
   * Subscribes with a full filter object (e.g. `{ types: ['request', 'response'] }`).
   */
  on(filters: IStreamFilters, handler: (envelope: IManageEnvelope) => void): Unsubscribe;
  on(
    selectorOrFilters: string | IStreamFilters,
    handler: (envelope: never) => void,
    options?: IStreamFilters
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
        this.context.onStreamError
      );
    }
    return this.stream;
  }

  /**
   * Shares the success/ID validation across sync and async example creation.
   */
  private async addExample(request: Parameters<HttpClient['createExample']>[0]): Promise<string> {
    const response = await this.client.createExample(request);

    if (!response?.success) {
      throw new Error(`Failed to set example: ${response?.message ?? 'Unknown error'}`);
    }

    if (!response.id) {
      throw new Error('Example created but no ID returned');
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

    return items.map((item: GeneratedRequestHistoryItem): IRequestHistoryItem => {
      const historyItem: IRequestHistoryItem = {
        ts: item.ts ?? Date.now(),
        url: item.url ?? '',
        method: (item.method as THistoryMethod) ?? 'GET',
        body: item.body,
        headers: (item.headers as Record<string, string | string[]>) ?? {},
      };
      if (item.seq !== undefined) historyItem.seq = item.seq;
      if (item.protocol !== undefined) historyItem.protocol = item.protocol as TProtocol;
      if (item.direction !== undefined) {
        historyItem.direction = item.direction as IRequestHistoryItem['direction'];
      }
      if (item.resolvedPath !== undefined) historyItem.resolvedPath = item.resolvedPath;
      if (item.responseCode !== undefined) historyItem.responseCode = item.responseCode;
      if (item.delay !== undefined) historyItem.delay = item.delay;
      return historyItem;
    });
  }

  /**
   * Returns the most recent request matching the given history options, if any.
   * Always orders newest-first regardless of options.order.
   */
  async getLastRequest(
    options?: IGetRequestHistoryOptions
  ): Promise<IRequestHistoryItem | undefined> {
    const requests = await this.getRequestList({ ...options, order: 'desc', limit: 1 });
    return requests[0];
  }

  /**
   * Builds a runtime-expression condition key (e.g. `{$request.query.foo}`,
   * `{$event.name}`) from a condition type and value. Throws for unsupported
   * condition types.
   */
  static toConditionKey(type: string, value: string): string {
    const normalizedType = type.toLowerCase();

    if (!VALID_CONDITION_TYPES.includes(normalizedType as ConditionType)) {
      throw new Error(
        `Invalid condition type: ${type}. Must be one of: ${VALID_CONDITION_TYPES.join(', ')}`
      );
    }

    if (PREFIXED_CONDITION_KEY.has(normalizedType)) {
      return `${CONDITION_KEY_PREFIXES[normalizedType.toUpperCase() as keyof typeof CONDITION_KEY_PREFIXES]}${value}}`;
    }

    return `${CONDITION_KEY_PREFIXES.REQUEST}${normalizedType}.${value}}`;
  }
}
