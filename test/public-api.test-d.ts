import {
  type AsyncTrigger,
  type ConditionType,
  type CookieRecord,
  type HeaderRecord,
  type IAsyncChannel,
  type IAsyncChannelActions,
  type IAsyncEventExample,
  type IAsyncExample,
  type IAsyncExampleRegistrar,
  type IAsyncExampleRequest,
  type IAsyncPushOptions,
  type IAsyncReplyExample,
  type IAsyncReplyResponse,
  type IClearExamplesOptions,
  type IConsumer,
  type IConsumerActions,
  type IConsumerEnvelope,
  type IConsumerStream,
  type IDisconnectOptions,
  type IEventEnvelope,
  type IExampleCleanupResult,
  type IExampleEnvelope,
  type IExampleIds,
  type IExampleRegistrar,
  type IFireEventOptions,
  type IGetRequestHistoryOptions,
  type IManageEnvelope,
  type IMockSDKConsumerInit,
  type IMockSDKOptions,
  type IOASMockApiErrorOptions,
  type IOASMockValidationErrorOptions,
  type IPushEnvelope,
  type IPushMessageOptions,
  type IRequestConditions,
  type IRequestEnvelope,
  type IRequestHistoryItem,
  type IResponseData,
  type IResponseEnvelope,
  type IScheduleEnvelope,
  type IStateApi,
  type IStreamDebugRecord,
  type IStreamEnvelopeMap,
  type IStreamFilters,
  type ISubscribedEnvelope,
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
  type TAsyncConditions,
  type TAsyncProtocol,
  type TConditionType,
  type TConsumerProtocol,
  type TDropKind,
  type TDuration,
  type TDurationMs,
  type TDurationSec,
  type TDurationString,
  type THistoryDirection,
  type THistoryMethod,
  type TMethod,
  type TProtocol,
  type TStateMap,
  type TStateOperator,
  type TStateSnapshot,
  type TStateValues,
  type TStateWriteValue,
  type TStreamDebugLogger,
  type TStreamDebugReason,
  type TStreamHostType,
  type TWebSocketFactory,
  type Unsubscribe,
  type URLSearchParamsInit,
  type WebSocketLike,
} from 'oasmock-sdk';
import type { PUBLIC_RUNTIME_EXPORTS } from './_shared/constants';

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

export type PublicValueExportCount = Assert<
  Equal<(typeof PUBLIC_VALUE_EXPORTS)['length'], (typeof PUBLIC_RUNTIME_EXPORTS)['length']>
>;

export type SdkEventValues = Assert<Equal<SDKEvent, 'connect' | 'receive' | '*'>>;

export const SDK_EVENT_RUNTIME_VALUES = [SDKEvent.CONNECT, SDKEvent.RECEIVE, SDKEvent.ANY] as const;

export type SdkEventRuntimeValues = Assert<
  Equal<typeof SDK_EVENT_RUNTIME_VALUES, readonly ['connect', 'receive', '*']>
>;

export type MockSdkConstructorAcceptsOptions = Assert<
  Equal<ConstructorParameters<typeof MockSDK>[1], IMockSDKOptions | undefined>
>;

export type AsyncReplyResponseExcludesDelayAndDrop = Assert<
  Equal<Extract<keyof IAsyncReplyResponse, 'delay' | 'drop'>, never>
>;

export type PublicUnionTypesPreserved = Assert<
  Equal<
    [TMethod, TProtocol, TConsumerProtocol, TAsyncProtocol, TDropKind, THistoryDirection],
    [
      'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE' | 'HEAD' | 'OPTIONS',
      'http' | 'ws' | 'signalr',
      'ws' | 'signalr',
      'ws' | 'http' | 'signalr',
      'reset' | 'close',
      'in' | 'out',
    ]
  >
>;

export type HistoryMethodIncludesAsync = Assert<Equal<THistoryMethod, TMethod | 'async'>>;

export type StreamHostTypePreserved = Assert<
  Equal<TStreamHostType, 'push' | 'consumer' | 'schedule' | 'request' | 'response' | 'example'>
>;

export type StreamEnvelopeMapValuesPreserved = Assert<
  Equal<
    [
      IStreamEnvelopeMap['push'],
      IStreamEnvelopeMap['consumer'],
      IStreamEnvelopeMap['schedule'],
      IStreamEnvelopeMap['request'],
      IStreamEnvelopeMap['response'],
      IStreamEnvelopeMap['example'],
      IStreamEnvelopeMap['subscribed'],
    ],
    [
      IPushEnvelope,
      IConsumerEnvelope,
      IScheduleEnvelope,
      IRequestEnvelope,
      IResponseEnvelope,
      IExampleEnvelope,
      ISubscribedEnvelope,
    ]
  >
>;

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

export type AsyncBuilderDurationParameters = Assert<
  Equal<
    [
      Parameters<IAsyncEventExample['withDelay']>[0],
      Parameters<IAsyncReplyExample['withDelay']>[0],
      Parameters<IAsyncChannel['onInterval']>[0],
    ],
    [TDurationString | TDurationMs, TDurationString | TDurationMs, TDurationString | TDurationMs]
  >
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

export type ApiErrorExposesExampleId = Assert<
  Equal<OASMockApiError['exampleId'], string | undefined>
>;

export type ApiErrorConstructorAcceptsExampleId = Assert<
  Equal<ConstructorParameters<typeof OASMockApiError>[4], string | undefined>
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

export type PublicSubscribeHandlerReturnsVoid = Assert<
  Equal<Parameters<ManagementStream['subscribe']>[1], (envelope: IManageEnvelope) => void>
>;

export type NonVoidExpressionCallbackAssignableToOnEvent = Assert<
  ((envelope: IEventEnvelope) => number) extends Parameters<MockSDK['onEvent']>[1] ? true : false
>;

export type NonVoidExpressionCallbackAssignableToSubscribe = Assert<
  ((envelope: IManageEnvelope) => number) extends Parameters<ManagementStream['subscribe']>[1]
    ? true
    : false
>;

export type MockSdkOnEventOptionsExcludeTypes = Assert<
  Equal<Parameters<MockSDK['onEvent']>[2], Omit<IStreamFilters, 'types'> | undefined>
>;

export type MockSdkAsyncConsumersSurface = Assert<
  Equal<
    MockSDK['asyncConsumers'],
    {
      getList: () => Promise<IConsumer[]>;
      disconnect: (connectionId: string, options?: IDisconnectOptions) => Promise<void>;
    }
  >
>;

export type MockSdkCloseReturnsVoid = Assert<Equal<ReturnType<MockSDK['close']>, void>>;

export type MockSdkCloseTakesNoArgs = Assert<Equal<Parameters<MockSDK['close']>, []>>;

export type MockSdkDisposeReturnsVoid = Assert<Equal<ReturnType<MockSDK['dispose']>, void>>;

export type MockSdkDisposeTakesNoArgs = Assert<Equal<Parameters<MockSDK['dispose']>, []>>;

export type MockSdkSetExampleAcceptsArgs = Assert<
  Equal<Parameters<MockSDK['setExample']>, [IRequestConditions, IResponseData]>
>;

export type MockSdkSetExampleReturnsId = Assert<
  Equal<ReturnType<MockSDK['setExample']>, Promise<string>>
>;

export type MockSdkDeleteExampleAcceptsId = Assert<
  Equal<Parameters<MockSDK['deleteExample']>, [string]>
>;

export type MockSdkDeleteExampleReturnsVoid = Assert<
  Equal<ReturnType<MockSDK['deleteExample']>, Promise<void>>
>;

export type MockSdkClearExamplesAcceptsOptions = Assert<
  Equal<Parameters<MockSDK['clearExamples']>[0], IClearExamplesOptions | undefined>
>;

export type MockSdkClearExamplesReturnsResult = Assert<
  Equal<ReturnType<MockSDK['clearExamples']>, Promise<IExampleCleanupResult>>
>;

export type MockSdkFireEventArgs = Assert<
  Equal<
    [Parameters<MockSDK['fireEvent']>[0], Parameters<MockSDK['fireEvent']>[1]],
    [string, IFireEventOptions | undefined]
  >
>;

export type MockSdkFireEventReturnsVoid = Assert<
  Equal<ReturnType<MockSDK['fireEvent']>, Promise<void>>
>;

export type MockSdkPushToChannelArgs = Assert<
  Equal<
    [Parameters<MockSDK['pushToChannel']>[0], Parameters<MockSDK['pushToChannel']>[1]],
    [string, IPushMessageOptions | undefined]
  >
>;

export type MockSdkPushToChannelReturnsVoid = Assert<
  Equal<ReturnType<MockSDK['pushToChannel']>, Promise<void>>
>;

export type MockSdkDisconnectConsumerArgs = Assert<
  Equal<
    [Parameters<MockSDK['disconnectConsumer']>[0], Parameters<MockSDK['disconnectConsumer']>[1]],
    [string, IDisconnectOptions | undefined]
  >
>;

export type MockSdkDisconnectConsumerReturnsVoid = Assert<
  Equal<ReturnType<MockSDK['disconnectConsumer']>, Promise<void>>
>;

export type MockSdkOnRequestArgs = Assert<
  Equal<
    [Parameters<MockSDK['onRequest']>[0], Parameters<MockSDK['onRequest']>[1]],
    [string, TMethod | undefined]
  >
>;

export type MockSdkOnRequestReturnsRequest = Assert<
  Equal<ReturnType<MockSDK['onRequest']>, MockSDKRequest>
>;

export type MockSdkAsyncChannelArgs = Assert<
  Equal<
    [Parameters<MockSDK['asyncChannel']>[0], Parameters<MockSDK['asyncChannel']>[1]],
    [string, TAsyncProtocol | undefined]
  >
>;

export type MockSdkAsyncChannelReturnsChannel = Assert<
  Equal<ReturnType<MockSDK['asyncChannel']>, IAsyncChannel>
>;

export type AsyncTriggerShape = Assert<
  Equal<AsyncTrigger, { kind: 'event'; name?: string } | { kind: 'interval'; interval: number }>
>;

export type ConsumerActionsShape = Assert<
  Equal<
    IConsumerActions,
    {
      disconnectConsumer(connectionId: string, options?: IDisconnectOptions): Promise<void>;
      pushToChannel(channel: string, options?: IPushMessageOptions): Promise<void>;
    }
  >
>;

export type AsyncExampleRegistrarShape = Assert<
  Equal<IAsyncExampleRegistrar, { addAsyncExample(params: IAsyncExampleRequest): Promise<string> }>
>;

export type AsyncChannelActionsShape = Assert<
  Equal<
    IAsyncChannelActions,
    {
      addAsyncExample(params: IAsyncExampleRequest): Promise<string>;
      pushToChannel(channel: string, options?: IPushMessageOptions): Promise<void>;
      getConsumerList(channel?: string): Promise<IConsumer[]>;
    }
  >
>;

export type ExampleRegistrarShape = Assert<
  Equal<
    IExampleRegistrar,
    { setExample(conditions: IRequestConditions, responseData: IResponseData): Promise<string> }
  >
>;

export type MockSdkConsumerInitShape = Assert<
  Equal<
    IMockSDKConsumerInit,
    {
      sdk: IConsumerActions;
      connectionId: string;
      channel: string;
      protocol?: TConsumerProtocol;
      streams?: IConsumerStream[];
      path?: string;
    }
  >
>;

export type MockSdkGetConsumerListReturnsConsumers = Assert<
  Equal<ReturnType<MockSDK['getConsumerList']>, Promise<IConsumer[]>>
>;

export type AsyncChannelOnReplyReturnsReplyExample = Assert<
  Equal<ReturnType<IAsyncChannel['onReply']>, IAsyncReplyExample>
>;

export type AsyncChannelOmitsFireEvent = Assert<
  Equal<Extract<keyof IAsyncChannel, 'fireEvent'>, never>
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

export type CookieRecordPreserved = Assert<Equal<CookieRecord, Record<string, string>>>;

export type HeaderRecordPreserved = Assert<Equal<HeaderRecord, Record<string, string | string[]>>>;

export type DurationPreserved = Assert<Equal<TDuration, number | string>>;

export type DurationAliasesPreserved = Assert<
  Equal<[TDurationString, TDurationMs, TDurationSec], [string, number, number]>
>;

export type AsyncExampleRequestDurationFields = Assert<
  Equal<
    Pick<IAsyncExampleRequest, 'interval' | 'delay' | 'ttl'>,
    {
      interval?: TDurationMs;
      delay?: TDurationString | TDurationMs;
      ttl?: TDurationString | TDurationSec;
    }
  >
>;

export type AsyncExampleRequestKindField = Assert<
  Equal<IAsyncExampleRequest['kind'], 'event' | 'interval' | 'reply' | undefined>
>;

export type AsyncConditionsPreserved = Assert<Equal<TAsyncConditions, Record<string, unknown>>>;

export type StateOperatorPreserved = Assert<
  Equal<
    TStateOperator,
    {
      value?: unknown;
      increment?: number | string;
      append?: unknown[];
      merge?: Record<string, unknown>;
    }
  >
>;

export type StateWriteValuePreserved = Assert<
  Equal<
    TStateWriteValue,
    TStateOperator | null | string | number | boolean | unknown[] | { [key: string]: unknown }
  >
>;

export type StreamDebugReasonPreserved = Assert<
  Equal<TStreamDebugReason, 'unsupported-data' | 'invalid-json' | 'invalid-envelope'>
>;

export type StreamDebugLoggerPreserved = Assert<
  Equal<TStreamDebugLogger, (record: IStreamDebugRecord) => void>
>;

export type WebSocketFactoryPreserved = Assert<
  Equal<TWebSocketFactory, (url: string) => WebSocketLike>
>;

export type UrlSearchParamsInitPreserved = Assert<
  Equal<
    URLSearchParamsInit,
    | URLSearchParams
    | string
    | Record<string, string | readonly string[]>
    | Iterable<[string, string]>
  >
>;

export type ExampleCleanupResultShape = Assert<Equal<IExampleCleanupResult, { deleted: string[] }>>;

export type ClearExamplesOptionsShape = Assert<
  Equal<
    IClearExamplesOptions,
    { batchSize?: number; concurrency?: number; timeout?: TDurationString | TDurationMs }
  >
>;

export type AsyncPushOptionsShape = Assert<
  Equal<
    IAsyncPushOptions,
    {
      ttl?: TDurationString | TDurationSec;
      validate?: boolean;
      once?: boolean;
      code?: number;
      headers?: Record<string, string | string[]>;
    }
  >
>;

export type ConditionTypeAliasPreserved = Assert<Equal<TConditionType, ConditionType>>;

export type ConditionTypeUnion = Assert<
  Equal<
    TConditionType,
    | 'path'
    | 'query'
    | 'header'
    | 'cookie'
    | 'body'
    | 'state'
    | 'env'
    | 'event'
    | 'connection'
    | 'message'
    | 'channel'
  >
>;

export type RequestBuilderConditionMethods = Assert<
  Equal<
    [
      Parameters<MockSDKRequest['withBody']>[0],
      Parameters<MockSDKRequest['withState']>[0],
      Parameters<MockSDKRequest['withEnv']>[0],
      Parameters<MockSDKRequest['withCondition']>,
      ReturnType<MockSDKRequest['withCondition']>,
    ],
    [
      Record<string, unknown>,
      Record<string, unknown>,
      Record<string, string>,
      [TConditionType, string, unknown],
      MockSDKRequest,
    ]
  >
>;

export type ApiErrorOptionsShape = Assert<
  Equal<
    IOASMockApiErrorOptions,
    {
      message: string;
      status?: number;
      details?: unknown;
      cause?: unknown;
      exampleId?: string;
    }
  >
>;

export type ValidationErrorOptionsShape = Assert<
  Equal<IOASMockValidationErrorOptions, { message: string; cause?: unknown }>
>;

export type FireEventOptionsShape = Assert<
  Equal<
    IFireEventOptions,
    {
      payload?: Record<string, unknown>;
      delay?: TDurationString | TDurationMs;
      global?: boolean;
    }
  >
>;

export type PushMessageOptionsShape = Assert<
  Equal<
    IPushMessageOptions,
    {
      connectionId?: string;
      payload?: unknown;
      delay?: TDurationString | TDurationMs;
    }
  >
>;

export type DisconnectOptionsShape = Assert<
  Equal<IDisconnectOptions, { code?: number; reason?: string; abrupt?: boolean }>
>;

export type ConsumerStreamShape = Assert<
  Equal<IConsumerStream, { connectionId?: string; invocationId?: string; streamId?: string }>
>;

export type RequestConditionsShape = Assert<
  Equal<Pick<IRequestConditions, 'path' | 'method'>, { path: string; method?: TMethod }>
>;

export type ResponseDataShape = Assert<
  Equal<
    Pick<
      IResponseData,
      'once' | 'validate' | 'ttl' | 'code' | 'body' | 'headers' | 'delay' | 'drop'
    >,
    {
      once?: boolean;
      validate?: boolean;
      ttl?: TDurationString | TDurationSec;
      code?: number;
      body?: string | number | boolean | unknown[] | { [key: string]: unknown };
      headers?: Record<string, string | string[]>;
      delay?: TDurationString | TDurationMs;
      drop?: TDropKind;
    }
  >
>;

export type AsyncExampleBuilderSurface = Assert<
  Equal<
    [
      ReturnType<IAsyncExample['withConditions']>,
      ReturnType<IAsyncExample['push']>,
      Parameters<IAsyncExample['push']>[1],
    ],
    [IAsyncExample, Promise<string>, IAsyncPushOptions | undefined]
  >
>;

export type ExampleIdsLedgerSurface = Assert<
  Equal<
    Pick<IExampleIds, 'size' | 'has' | 'remove' | 'reset'>,
    {
      readonly size: number;
      has(id: string): boolean;
      remove(id: string): boolean;
      reset(): void;
    }
  >
>;

export type ExampleIdsAddReturnsThis = Assert<Equal<ReturnType<IExampleIds['add']>, IExampleIds>>;

declare const sdk: MockSDK;

class ScopedCustomMockSDK extends MockSDK {
  protected override createScopeInstance(options?: IMockSDKOptions): ScopedCustomMockSDK {
    return this.buildScope(ScopedCustomMockSDK, options);
  }

  custom(): string {
    return 'custom';
  }
}

declare const scopedSdk: ScopedCustomMockSDK;

export type BaseCreateScopeReturnsMockSDK = Assert<
  Equal<ReturnType<MockSDK['createScope']>, MockSDK>
>;

export type SubclassCreateScopeReturnsSubclass = Assert<
  Equal<ReturnType<ScopedCustomMockSDK['createScope']>, ScopedCustomMockSDK>
>;

export function baseCreateScopeReturnsMockSDK(): MockSDK {
  const scope = sdk.createScope();
  void (true as Assert<Equal<typeof scope, MockSDK>>);
  return scope;
}

export function subclassCreateScopeReturnsSubclass(): ScopedCustomMockSDK {
  const scope = scopedSdk.createScope();
  void (true as Assert<Equal<typeof scope, ScopedCustomMockSDK>>);
  return scope;
}

export function onTypeRequestInfersRequestEnvelope(): void {
  sdk.onType('request', (envelope) => {
    void (true as Assert<Equal<typeof envelope, IRequestEnvelope>>);
    const requestId: string | undefined = envelope.request.requestId;
    void requestId;
  });
}

export function onTypeAcceptsLegacyWideUnionHandler(): void {
  const legacyHandler: (envelope: IManageEnvelope) => void = () => {};
  sdk.onType('request', legacyHandler);
}

export function managementStreamOnEnvelopeTypeInfersEnvelope(): void {
  const stream = null as unknown as ManagementStream;
  stream.onEnvelopeType('request', (envelope) => {
    void (true as Assert<Equal<typeof envelope, IRequestEnvelope>>);
    const requestId: string | undefined = envelope.request.requestId;
    void requestId;
  });
  stream.onEnvelopeType('subscribed', (envelope) => {
    void (true as Assert<Equal<typeof envelope, ISubscribedEnvelope>>);
  });
  const legacyHandler: (envelope: IManageEnvelope) => void = () => {};
  stream.onEnvelopeType('request', legacyHandler);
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

export function onLegacyStringOverloadsRemainCompatible(): Unsubscribe[] {
  const handler = () => {};
  return [
    sdk.on('push', handler),
    sdk.on('consumer', handler),
    sdk.on('schedule', handler),
    sdk.on('user.created', handler),
    sdk.on('request', handler),
    sdk.onEvent('request', handler),
    sdk.onType('request', handler),
  ];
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

export async function runInScopeInfersResult(): Promise<number> {
  return sdk.runInScope(async (scope) => {
    void (true as Assert<Equal<typeof scope, MockSDK>>);
    return 42;
  });
}

export async function runInScopeAcceptsSyncScenario(): Promise<string> {
  return sdk.runInScope((scope) => {
    void (true as Assert<Equal<typeof scope, MockSDK>>);
    return 'ok';
  });
}

export async function subclassRunInScopeInfersScopeAndResult(): Promise<number> {
  return scopedSdk.runInScope(async (scope) => {
    void (true as Assert<Equal<typeof scope, ScopedCustomMockSDK>>);
    const value: string = scope.custom();
    void value;
    return 42;
  });
}

export async function subclassRunInScopeAcceptsSyncScenario(): Promise<string> {
  return scopedSdk.runInScope((scope) => {
    void (true as Assert<Equal<typeof scope, ScopedCustomMockSDK>>);
    return scope.custom();
  });
}

export async function stateApiSurface(): Promise<void> {
  await sdk.state.set(
    { greeting: 'hello', 'orders.count': { increment: 1 }, obsolete: null },
    '/v1'
  );
  const mixedStateValues: TStateValues = {
    count: { increment: '2', append: [9] },
    replaced: { value: 4, increment: 'ignored' },
    extra: { value: 1, extra: true },
    explicitNull: { value: null },
  };
  await sdk.state.set(mixedStateValues, '/v1');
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

export function requestBuilderConditionSurface(): Promise<string> {
  return sdk
    .onRequest('/orders', 'POST')
    .withBody({ 'items.id': '1' })
    .withState({ counter: { increment: 1 } })
    .withEnv({ API_KEY: 'secret' })
    .withCondition('query', 'id', '123')
    .withHeaders({ authorization: 'Bearer token' })
    .withCookies({ session: 'abc' })
    .withSearchParams({ page: '1' })
    .respondWith({ code: 201 });
}

export function asyncEventPushAcceptsResponseOptions(channel: IAsyncChannel): Promise<string> {
  return channel
    .onEvent('user.created')
    .push({ ok: true }, { code: 201, headers: { 'x-reply': ['a', 'b'] } });
}

export function asyncEventPushRejectsDropOption(channel: IAsyncChannel): Promise<string> {
  const example = channel.onEvent('user.created');
  // @ts-expect-error drop is not supported on async push options
  return example.push({ ok: true }, { drop: 'reset' });
}

export function apiErrorOptionsConstructors(): [OASMockApiError, OASMockValidationError] {
  return [
    new OASMockApiError({ message: 'failed', status: 400, details: {}, exampleId: 'ex-1' }),
    new OASMockValidationError({ message: 'invalid', cause: new TypeError('bad') }),
  ];
}

export function publicSubscriptionHandlersAcceptExpressionBodiedCallbacks(
  stream: ManagementStream
): void {
  const events: IEventEnvelope[] = [];
  const pushes: IPushEnvelope[] = [];
  const all: IManageEnvelope[] = [];
  sdk.onEvent('evt', (env) => events.push(env));
  sdk.onType('push', (env) => pushes.push(env));
  sdk.on('evt', (env) => events.push(env));
  sdk.on('push', (env) => pushes.push(env));
  sdk.on({ types: 'request' }, (env) => all.push(env));
  stream.subscribe({ types: ['push'] }, (env) => all.push(env));
  stream.onEventName('evt', (env) => events.push(env));
  stream.onEnvelopeType('push', (env) => pushes.push(env));
}

export function consumerConstructors(sdk: MockSDK): MockSDKConsumer[] {
  return [
    new MockSDKConsumer({ sdk, connectionId: 'conn-1', channel: '/ch' }),
    new MockSDKConsumer(sdk, 'conn-1', '/ch'),
    new MockSDKConsumer(sdk, 'conn-1', '/ch', 'ws', [], '/hub/ws/account/qa'),
  ];
}

export function lowLevelConstructionSurface(
  actions: IConsumerActions,
  asyncRegistrar: IAsyncExampleRegistrar,
  channelActions: IAsyncChannelActions,
  exampleRegistrar: IExampleRegistrar
): [
  MockSDKConsumer,
  MockSDKAsyncChannel,
  MockSDKAsyncExample,
  MockSDKAsyncEventExample,
  MockSDKRequest,
] {
  const consumerInit: IMockSDKConsumerInit = {
    sdk: actions,
    connectionId: 'conn-1',
    channel: '/ch',
  };
  const intervalTrigger: AsyncTrigger = { kind: 'interval', interval: 1000 };
  const eventTrigger: AsyncTrigger = { kind: 'event', name: 'user.created' };
  return [
    new MockSDKConsumer(consumerInit),
    new MockSDKAsyncChannel(channelActions, '/ch', 'signalr'),
    new MockSDKAsyncExample(asyncRegistrar, '/ch', 'ws', intervalTrigger),
    new MockSDKAsyncEventExample(asyncRegistrar, '/ch', 'ws', eventTrigger),
    new MockSDKRequest(exampleRegistrar, { path: '/orders', method: 'POST' }),
  ];
}
