import {
  type IAsyncChannel,
  type IAsyncEventExample,
  type IAsyncExampleRequest,
  type IAsyncReplyExample,
  type IAsyncReplyResponse,
  type IConsumer,
  type IEventEnvelope,
  type IGetRequestHistoryOptions,
  type IMockSDKOptions,
  type IPushEnvelope,
  type IPushMessageOptions,
  type IRequestEnvelope,
  type IRequestHistoryItem,
  type IStateApi,
  type IStreamDebugRecord,
  type IStreamEnvelopeMap,
  type IStreamFilters,
  ManagementStream,
  MockSDK,
  MockSDKAsyncChannel,
  MockSDKAsyncEventExample,
  MockSDKAsyncExample,
  MockSDKAsyncReplyExample,
  MockSDKConsumer,
  MockSDKRequest,
  OASMockApiError,
  OASMockValidationError,
  SDKEvent,
  type THistoryMethod,
  type TMethod,
  type TProtocol,
  type TStateMap,
  type TStateSnapshot,
  type TStateValues,
  type Unsubscribe,
} from 'oasmock-sdk';

type Equal<X, Y> =
  (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? true : false;
type Assert<T extends true> = T;

export const PUBLIC_VALUE_EXPORTS = [
  ManagementStream,
  MockSDK,
  MockSDKAsyncChannel,
  MockSDKAsyncEventExample,
  MockSDKAsyncExample,
  MockSDKAsyncReplyExample,
  MockSDKConsumer,
  MockSDKRequest,
  OASMockApiError,
  OASMockValidationError,
  SDKEvent,
] as const;

export type PublicValueExportCount = Assert<Equal<(typeof PUBLIC_VALUE_EXPORTS)['length'], 11>>;

export type SdkEventValues = Assert<Equal<SDKEvent, 'connect' | 'receive' | '*'>>;

export type MockSdkConstructorAcceptsOptions = Assert<
  Equal<ConstructorParameters<typeof MockSDK>[1], IMockSDKOptions | undefined>
>;

export type AsyncReplyResponseExcludesDelayAndDrop = Assert<
  Equal<Extract<keyof IAsyncReplyResponse, 'delay' | 'drop'>, never>
>;

export type HistoryMethodIncludesAsync = Assert<Equal<THistoryMethod, TMethod | 'async'>>;

export type HistoryItemMethodUsesHistoryMethod = Assert<
  Equal<IRequestHistoryItem['method'], THistoryMethod | undefined>
>;

export type HistoryItemOptionalFields = Assert<
  Equal<
    Pick<IRequestHistoryItem, 'ts' | 'url' | 'method' | 'headers'>,
    {
      ts?: number;
      url?: string;
      method?: THistoryMethod;
      headers?: Record<string, string | string[]>;
    }
  >
>;

export type AsyncEventWithDelayReturnsThis = Assert<
  Equal<ReturnType<IAsyncEventExample['withDelay']>, IAsyncEventExample>
>;

export type AsyncChannelPushAcceptsMessageOptions = Assert<
  Equal<Parameters<IAsyncChannel['push']>[1], Omit<IPushMessageOptions, 'payload'> | undefined>
>;

export type StreamDebugRecordShape = Assert<
  Equal<IStreamDebugRecord['reason'], 'unsupported-data' | 'invalid-json' | 'invalid-envelope'>
>;

export type MockSdkOptionsAcceptFetchAndDebug = Assert<
  Equal<
    Pick<IMockSDKOptions, 'fetch' | 'onStreamDebug'>,
    {
      fetch?: typeof fetch;
      onStreamDebug?: (record: IStreamDebugRecord) => void;
    }
  >
>;

export type GetLastRequestAcceptsHistoryOptions = Assert<
  Equal<Parameters<MockSDK['getLastRequest']>[0], IGetRequestHistoryOptions | undefined>
>;

export type GetLastRequestReturnsOptionalHistoryItem = Assert<
  Equal<ReturnType<MockSDK['getLastRequest']>, Promise<IRequestHistoryItem | undefined>>
>;

export type GetRequestListAcceptsHistoryOptions = Assert<
  Equal<Parameters<MockSDK['getRequestList']>[0], IGetRequestHistoryOptions | undefined>
>;

export type StateClearNamespaceAcceptsOptionalNamespace = Assert<
  Equal<Parameters<IStateApi['clearNamespace']>[0], string | undefined>
>;

export type StateClearNamespaceReturnsVoidPromise = Assert<
  Equal<ReturnType<IStateApi['clearNamespace']>, Promise<void>>
>;

export type StateApiOmitsLegacyClear = Assert<Equal<Extract<keyof IStateApi, 'clear'>, never>>;

export type StateApiGetAcceptsOptionalNamespace = Assert<
  Equal<Parameters<IStateApi['get']>[0], string | undefined>
>;

export type StateApiSetAcceptsStateValues = Assert<
  Equal<Parameters<IStateApi['set']>[0], TStateValues>
>;

export type StateApiSetAcceptsOptionalNamespace = Assert<
  Equal<Parameters<IStateApi['set']>[1], string | undefined>
>;

export type StateApiListReturnsSnapshot = Assert<
  Equal<ReturnType<IStateApi['list']>, Promise<TStateSnapshot>>
>;

export type StateApiGetReturnsStateMap = Assert<
  Equal<ReturnType<IStateApi['get']>, Promise<TStateMap>>
>;

export type MockSdkHidesStateMethods = Assert<
  Equal<
    Extract<keyof MockSDK, 'listState' | 'getState' | 'setState' | 'clearState' | 'clearAllState'>,
    never
  >
>;

export type MockSdkStateIsIStateApi = Assert<Equal<MockSDK['state'], IStateApi>>;

export type MockSdkAddAsyncExampleAcceptsRequest = Assert<
  Equal<Parameters<MockSDK['addAsyncExample']>[0], IAsyncExampleRequest>
>;

export type MockSdkOnEventSelectorIsString = Assert<
  Equal<Parameters<MockSDK['onEvent']>[0], string>
>;

export type MockSdkOnEventInfersEventEnvelope = Assert<
  Equal<Parameters<MockSDK['onEvent']>[1], (envelope: IEventEnvelope) => void>
>;

export type MockSdkOnEventOptionsExcludeTypes = Assert<
  Equal<Parameters<MockSDK['onEvent']>[2], Omit<IStreamFilters, 'types'> | undefined>
>;

export type MockSdkGetConsumerListReturnsConsumers = Assert<
  Equal<ReturnType<MockSDK['getConsumerList']>, Promise<IConsumer[]>>
>;

export type AsyncChannelOnReplyReturnsReplyExample = Assert<
  Equal<ReturnType<IAsyncChannel['onReply']>, IAsyncReplyExample>
>;

export type StreamEnvelopeMapKeys = Assert<
  Equal<
    keyof IStreamEnvelopeMap,
    'push' | 'consumer' | 'schedule' | 'request' | 'response' | 'example' | 'subscribed'
  >
>;

type StreamFilterFields =
  | 'events'
  | 'channels'
  | 'types'
  | 'methods'
  | 'paths'
  | 'pathGlobs'
  | 'pathPrefixes'
  | 'protocols'
  | 'responseCodes'
  | 'bodyFields'
  | 'queryFields';

export type StreamFiltersExposeAllServerFields = Assert<
  Equal<keyof IStreamFilters, StreamFilterFields>
>;

export type StreamFilterEventsAcceptScalarOrArray = Assert<
  Equal<IStreamFilters['events'], string | readonly string[] | undefined>
>;

export type StreamFilterProtocolsAcceptScalarOrArray = Assert<
  Equal<IStreamFilters['protocols'], TProtocol | readonly TProtocol[] | undefined>
>;

export type StreamFilterResponseCodesAcceptScalarOrArray = Assert<
  Equal<IStreamFilters['responseCodes'], number | readonly number[] | undefined>
>;

declare const sdk: MockSDK;

export function onTypeRequestInfersRequestEnvelope(): void {
  sdk.onType('request', (envelope) => {
    void (true as Assert<Equal<typeof envelope, IRequestEnvelope>>);
    const requestId: string | undefined = envelope.request.requestId;
    void requestId;
  });
}

export function onEventInfersEventEnvelope(): void {
  sdk.onEvent('request', (envelope) => {
    void (true as Assert<Equal<typeof envelope, IEventEnvelope>>);
    const name: string | undefined = envelope.event.name;
    void name;
  });
}

export function onStringInfersEventEnvelope(): void {
  sdk.on('request', (envelope) => {
    void (true as Assert<Equal<typeof envelope, IEventEnvelope>>);
    const name: string | undefined = envelope.event.name;
    void name;
  });
}

export function onLegacyPushInfersPushEnvelope(): void {
  sdk.on('push', (envelope) => {
    void (true as Assert<Equal<typeof envelope, IPushEnvelope>>);
    const channel: string | undefined = envelope.push.channel;
    void channel;
  });
}

export function onLegacyAliasRejectsEventHandler(): void {
  // @ts-expect-error legacy alias cannot be annotated as an event handler
  sdk.on('push', (envelope: IEventEnvelope) => {
    void envelope;
  });
}

export function onEventRejectsTypesOption(): void {
  // @ts-expect-error onEvent options omit types
  sdk.onEvent('user.created', () => {}, { types: 'request' });
}

export function onTypeRejectsTypesOption(): void {
  // @ts-expect-error onType options omit types
  sdk.onType('request', () => {}, { types: 'response' });
}

export function onLegacyStringRejectsTypesOption(): void {
  // @ts-expect-error legacy string selector options omit types
  sdk.on('push', () => {}, { types: 'request' });
}

export function onEventStringRejectsTypesOption(): void {
  // @ts-expect-error event-name string selector options omit types
  sdk.on('user.created', () => {}, { types: 'request' });
}

export function onFullFilterAcceptsTypes(): void {
  sdk.on({ types: ['request', 'response'] }, () => {});
}

export function onSingleTypeFilterInfersEnvelope(): void {
  sdk.on({ types: 'request' }, (envelope) => {
    void (true as Assert<Equal<typeof envelope, IRequestEnvelope>>);
    const requestId: string | undefined = envelope.request.requestId;
    void requestId;
  });
  sdk.on({ types: ['request'] as const }, (envelope) => {
    void (true as Assert<Equal<typeof envelope, IRequestEnvelope>>);
  });
}

export function onEventAcceptsStreamFilterOptions(): Unsubscribe {
  return sdk.onEvent('user.created', () => {}, {
    events: ['user.created'],
    channels: '/schema/user/updates',
    methods: ['GET'],
    paths: '/orders',
    pathGlobs: '/orders/*',
    pathPrefixes: '/orders',
    protocols: ['http', 'ws'],
    responseCodes: 200,
    bodyFields: { kind: ['a', 'b'] },
    queryFields: { page: '1' },
  });
}

export function subscribeWithScalarAndArrayFilters(): Unsubscribe {
  return sdk.on(
    {
      types: 'request',
      channels: ['/a', '/b'],
      protocols: 'http',
      responseCodes: [200],
      bodyFields: { kind: 'checkout' },
    },
    () => {}
  );
}

export function getLastRequestAcceptsHistoryOptions(): Promise<IRequestHistoryItem | undefined> {
  return sdk.getLastRequest({
    pathPrefix: '/orders',
    method: 'async',
    protocol: 'ws',
    order: 'desc',
    fromSeq: 10,
    offset: 2,
    limit: 1,
  });
}

export async function stateApiSurface(): Promise<void> {
  await sdk.state.set(
    { greeting: 'hello', 'orders.count': { increment: 1 }, obsolete: null },
    '/v1'
  );
  const namespace: TStateMap = await sdk.state.get('/v1');
  const all: TStateSnapshot = await sdk.state.list();
  await sdk.state.clearNamespace();
  await sdk.state.clearNamespace('/v1');
  await sdk.state.clearAll();
  void namespace;
  void all;
}

export function asyncChannelEventSurface(channel: IAsyncChannel): Promise<string> {
  return channel
    .onEvent(SDKEvent.ANY)
    .withConditions({ '{$event.name}': 'user.created' })
    .withDelay('50ms')
    .pushOnce({ ok: true });
}

export function asyncChannelReplySurface(channel: IAsyncChannel): Promise<string> {
  return channel
    .onReply()
    .withConditions({ '{$message.payload.kind}': 'ping' })
    .withDelay('250ms')
    .withDrop('close')
    .respondWithOnce({ body: { kind: 'pong' } });
}
