import { resolveDropKind } from '../internal/async-request';
import { resolveDelayMs } from '../internal/duration';
import type { MockSDK } from '../mock-sdk';
import type {
  IAsyncReplyExample,
  IAsyncReplyResponse,
  TAsyncConditions,
  TAsyncProtocol,
  TDropKind,
  TDuration,
} from '../types';

/**
 * Builder for dynamic AsyncAPI reply examples. Created via
 * IAsyncChannel.onReply(); conditions select replies via request/message/
 * channel contexts, optionally combined with connection conditions on
 * WS/SignalR targets. Omitting conditions registers an unconditional reply.
 */
export class MockSDKAsyncReplyExample implements IAsyncReplyExample {
  private readonly conditions: TAsyncConditions = {};
  private delay?: TDuration;
  private drop?: TDropKind;

  constructor(
    private readonly sdk: MockSDK,
    private readonly channel: string,
    private readonly protocol: TAsyncProtocol
  ) {}

  /**
   * Adds reply match conditions (full runtime-expression keys).
   */
  withConditions(conditions: TAsyncConditions): this {
    Object.assign(this.conditions, conditions);
    return this;
  }

  /**
   * Delays the reply write after matching.
   */
  withDelay(timer: TDuration): this {
    this.delay = timer;
    return this;
  }

  /**
   * Drops the transport instead of writing a reply.
   */
  withDrop(drop: TDropKind): this {
    this.drop = drop;
    return this;
  }

  /**
   * Registers the reply example and returns its ID.
   */
  respondWith(responseData: IAsyncReplyResponse): Promise<string> {
    return this.register(responseData, responseData.once);
  }

  /**
   * Registers a one-shot reply example (removed after first match).
   */
  respondWithOnce(responseData: IAsyncReplyResponse): Promise<string> {
    return this.register(responseData, true);
  }

  private async register(
    responseData: IAsyncReplyResponse,
    once: boolean | undefined
  ): Promise<string> {
    const conditions = Object.keys(this.conditions).length > 0 ? { ...this.conditions } : undefined;

    return this.sdk.addAsyncExample({
      channel: this.channel,
      protocol: this.protocol,
      conditions,
      delay: this.delay !== undefined ? resolveDelayMs(this.delay) : undefined,
      code: responseData.code,
      headers: responseData.headers,
      drop: this.drop !== undefined ? resolveDropKind(this.drop) : undefined,
      once,
      ttl: responseData.ttl,
      validate: responseData.validate,
      payload: responseData.body,
    });
  }
}
