import { MockSDKAsyncChannel } from './async/mock-sdk-async-channel';
import { ManagementStream } from './async/mock-sdk-stream';
import { DEFAULT_ASYNC_PROTOCOL } from './constants';
import { toConditionKey } from './internal/condition-key';
import { ExampleService } from './internal/example-service';
import {
  mapHistoryOptionsToGetRequestsData,
  mapRequestHistoryResponse,
  mapValidatedHistoryOptionsToGetRequestsData,
  validateHistoryOptions,
} from './internal/history-mapper';
import { mapAsyncExampleToRequest, mapConditionsToAddExampleRequest } from './internal/mappers';
import { MessagingService } from './internal/messaging-service';
import { runScenarioAndCleanup, unwrapOutcome } from './internal/run-scope';
import {
  buildStreamUrl,
  deriveScopeContext,
  type IInternalMockSDKOptions,
  type IMockSDKContext,
  INTERNAL_CONTEXT,
  resolveSdkContext,
} from './internal/sdk-context';
import { StateService } from './internal/state-service';
import { buildEventFilters, buildTypeFilters } from './internal/stream/filter-builders';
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
  TMethod,
  Unsubscribe,
} from './types';

type TIndexedThis<T> = T & Record<string, unknown>;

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

/**
 * Entry point of the SDK: talks to an OASMock server over its HTTP control API
 * and lets you register mock examples, inspect request history, drive async
 * (AsyncAPI) targets, and subscribe to the management stream.
 */
export class MockSDK {
  private readonly context: IMockSDKContext;
  private readonly examples: ExampleService;
  private readonly stateService: StateService;
  private readonly messaging: MessagingService;
  private stream?: ManagementStream;

  /**
   * Creates a client bound to the OASMock server at `baseUrl`.
   */
  constructor(baseUrl: string, options?: IMockSDKOptions) {
    this.context = resolveSdkContext(baseUrl, options);
    this.examples = new ExampleService({
      client: this.context.client,
      trackExamples: this.context.trackExamples,
    });
    this.stateService = new StateService(this.context.client);
    this.messaging = new MessagingService(this.context.client);
  }

  /**
   * Client-based ledger of example IDs created through this instance or scope.
   * Mutations are local only and never issue network requests.
   */
  get exampleIds(): IExampleIds {
    return this.examples.exampleIds;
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
   * Returns a base `MockSDK` by default. A subclass that returns a scope of its
   * own type overrides `createScopeInstance()` and calls
   * `this.buildScope(MySDK, options)`; the return type follows that override.
   */
  createScope(options?: IMockSDKOptions): ReturnType<TIndexedThis<this>['createScopeInstance']> {
    return this.createScopeInstance(options) as ReturnType<
      TIndexedThis<this>['createScopeInstance']
    >;
  }

  /**
   * Builds the scope as a base `MockSDK` over this instance's shared context.
   * Override this protected hook when a subclass must return a scope of its own
   * type, for example `return this.buildScope(MySDK, options);`.
   */
  protected createScopeInstance(options?: IMockSDKOptions): MockSDK {
    return this.buildScope(MockSDK, options);
  }

  /**
   * Runs a scenario inside a fresh scope, always clearing scoped examples and
   * closing scoped management streams afterwards. Returns the scenario result.
   * The scope always has example tracking enabled so its cleanup ledger
   * captures examples created in the scenario, even when this instance was
   * constructed with `{ trackExamples: false }`.
   * When both the scenario and cleanup fail, rejects with an `AggregateError`
   * containing both errors. The callback scope follows this instance's
   * `createScope()` return type.
   */
  async runInScope<T>(
    scenario: (scope: ReturnType<this['createScope']>) => Promise<T> | T
  ): Promise<T> {
    const scope = this.createScope({ trackExamples: true });
    const outcome = await runScenarioAndCleanup(scenario, scope);
    return unwrapOutcome(outcome);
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
    const context = deriveScopeContext(this.context, options);
    const scopeOptions: IInternalMockSDKOptions =
      typeof options === 'object' && options !== null ? { ...options } : {};
    Object.defineProperty(scopeOptions, INTERNAL_CONTEXT, {
      value: context,
      enumerable: false,
      configurable: true,
    });
    return new ScopeType(context.baseUrl, scopeOptions);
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
    list: () => this.stateService.list(),
    get: (namespace) => this.stateService.get(namespace),
    set: (values, namespace) => this.stateService.set(values, namespace),
    clearNamespace: (namespace) => this.stateService.clearNamespace(namespace),
    clearAll: () => this.stateService.clearAll(),
  };

  /**
   * Registers a mock example for the given request conditions and response data.
   * Returns the unique ID of the created example.
   */
  async setExample(conditions: IRequestConditions, responseData: IResponseData): Promise<string> {
    return this.examples.add(mapConditionsToAddExampleRequest(conditions, responseData));
  }

  /**
   * Registers an async (AsyncAPI) example from builder parameters.
   */
  async addAsyncExample(params: IAsyncExampleRequest): Promise<string> {
    return this.examples.add(mapAsyncExampleToRequest(params));
  }

  /**
   * Removes a dynamic example, cancelling any recurring delivery, and untracks
   * the ID on success or 404.
   */
  async deleteExample(exampleId: string): Promise<void> {
    await this.examples.delete(exampleId);
  }

  /**
   * Deletes every example snapshotted from this client's ledger in fixed-size
   * batches sized by `batchSize` (default 8; `concurrency` is a deprecated
   * alias, and specifying both rejects). A 404 counts as success. Successfully
   * deleted IDs leave the ledger; failed IDs stay tracked for a later retry, as
   * do IDs added while cleanup is in flight. If any explicit deletion error
   * occurs (neither 2xx nor 404), the returned promise rejects with an
   * AggregateError after the remaining attempts settle; every entry is an
   * OASMockApiError naming the example it belongs to and carrying its
   * `exampleId`.
   */
  async clearExamples(options: IClearExamplesOptions = {}): Promise<IExampleCleanupResult> {
    return this.examples.clear(options);
  }

  /**
   * Fires a named event, broadcasting it over all loaded schemas by default.
   * This operation is global; it is not scoped to a channel.
   */
  async fireEvent(name: string, options: IFireEventOptions = {}): Promise<void> {
    return this.messaging.fireEvent(name, options);
  }

  /**
   * Pushes a message to channel consumers (targeted or broadcast).
   */
  async pushToChannel(channel: string, options: IPushMessageOptions = {}): Promise<void> {
    return this.messaging.pushToChannel(channel, options);
  }

  /**
   * Lists the currently connected consumers, optionally filtered by channel.
   */
  async getConsumerList(channel?: string): Promise<IConsumer[]> {
    return this.messaging.getConsumerList(channel);
  }

  /**
   * Force-disconnects a consumer, with optional close control.
   */
  async disconnectConsumer(connectionId: string, options: IDisconnectOptions = {}): Promise<void> {
    return this.messaging.disconnectConsumer(connectionId, options);
  }

  /**
   * Subscribes to `event` envelopes by event name. Returns an unsubscribe fn.
   * An empty event selector (`''`) means wildcard (all events); an explicit
   * `'*'` (or `SDKEvent.ANY`) is preferred for clarity.
   */
  onEvent(
    event: string,
    handler: (envelope: IEventEnvelope) => void,
    options?: Omit<IStreamFilters, 'types'>
  ): Unsubscribe {
    return this.getStream().subscribe(
      buildEventFilters(event, options),
      handler as Parameters<ManagementStream['subscribe']>[1]
    );
  }

  /**
   * Subscribes to envelopes of a domain or control type
   * (`push`, `consumer`, `schedule`, `request`, `response`, `example`, `subscribed`).
   * Rejects empty, whitespace-only, or unknown kinds with
   * `OASMockValidationError` before opening a subscription.
   * Returns an unsubscribe fn.
   */
  onType<K extends keyof IStreamEnvelopeMap>(
    kind: K,
    handler: (envelope: IStreamEnvelopeMap[K]) => void,
    options?: Omit<IStreamFilters, 'types'>
  ): Unsubscribe {
    const filters = buildTypeFilters(kind, options);
    return this.getStream().subscribe(
      filters,
      handler as Parameters<ManagementStream['subscribe']>[1]
    );
  }

  /**
   * Legacy compatibility alias for `'push'`, `'consumer'`, and `'schedule'`.
   *
   * Ambiguous with event names because plain string selectors are dispatched
   * by value: these legacy aliases are treated as envelope types, whereas
   * strings like `'request'` are treated as event names.
   *
   * @deprecated Use `onType(kind, handler, options?)` for domain/control
   * envelope types and `onEvent(event, handler, options?)` for event names.
   */
  on<K extends TLegacyStreamType>(
    kind: K,
    handler: (envelope: IStreamEnvelopeMap[K]) => void,
    options?: Omit<IStreamFilters, 'types'>
  ): Unsubscribe;
  /**
   * Subscribes to `event` envelopes by event name. Any string outside the
   * legacy aliases is an event name.
   *
   * Ambiguous with envelope types because plain string selectors are
   * dispatched by value: `'request'` is treated as an event name while legacy
   * aliases (`'push'`, `'consumer'`, `'schedule'`) are treated as envelope
   * types.
   *
   * @deprecated Use `onEvent(event, handler, options?)` for event names and
   * `onType(kind, handler, options?)` for domain/control envelope types.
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
        buildStreamUrl(this.context.baseUrl),
        this.context.wsFactory,
        this.context.onStreamError,
        this.context.onStreamDebug
      );
    }
    return this.stream;
  }

  /**
   * Fetches the history of requests received by the mock server, optionally
   * filtered by path, method, or time range.
   */
  async getRequestList(options?: IGetRequestHistoryOptions): Promise<IRequestHistoryItem[]> {
    return this.getRequestListByQuery(mapHistoryOptionsToGetRequestsData(options));
  }

  /**
   * Returns the most recent request matching the given history options, if any.
   * Validates caller-supplied options, then always requests `order: 'desc'`,
   * `limit: 1`, and omits `offset` regardless of valid supplied values.
   */
  async getLastRequest(
    options?: IGetRequestHistoryOptions
  ): Promise<IRequestHistoryItem | undefined> {
    const validated = validateHistoryOptions(options);
    const query: IGetRequestHistoryOptions = {
      ...(validated ?? {}),
      order: 'desc',
      limit: 1,
    };
    delete query.offset;
    const requests = await this.getRequestListByQuery(
      mapValidatedHistoryOptionsToGetRequestsData(query)
    );
    return requests[0];
  }

  private async getRequestListByQuery(
    query: ReturnType<typeof mapValidatedHistoryOptionsToGetRequestsData>
  ): Promise<IRequestHistoryItem[]> {
    const response = await this.context.client.getRequests(query);
    return mapRequestHistoryResponse(response);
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
