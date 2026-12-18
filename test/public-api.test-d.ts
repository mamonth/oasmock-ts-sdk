import type {
  IAsyncExampleRequest,
  IAsyncReplyResponse,
  IEventEnvelope,
  IPushEnvelope,
  IRequestEnvelope,
  IStateApi,
  MockSDK,
} from 'oasmock-sdk';

type Equal<X, Y> =
  (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? true : false;
type Assert<T extends true> = T;

export type AsyncReplyResponseExcludesDelayAndDrop = Assert<
  Equal<Extract<keyof IAsyncReplyResponse, 'delay' | 'drop'>, never>
>;

export type StateClearAcceptsOptionalNamespace = Assert<
  Equal<Parameters<IStateApi['clear']>[0], string | undefined>
>;

export type StateClearReturnsVoidPromise = Assert<
  Equal<ReturnType<IStateApi['clear']>, Promise<void>>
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
