import { OASMockValidationError } from '../errors';
import { assertKnownKeys, assertRecord, assertRequiredString } from '../internal/guards';
import type { IAsyncExampleRegistrar } from '../internal/ports';
import { validateAsyncExampleRegistrar, validateAsyncProtocol } from '../internal/validation';
import type {
  IAsyncReplyExample,
  IAsyncReplyResponse,
  TAsyncConditions,
  TAsyncProtocol,
  TDropKind,
  TDurationMs,
  TDurationString,
} from '../types';

const REPLY_RESPONSE_DATA_KEYS = [
  'once',
  'validate',
  'ttl',
  'code',
  'body',
  'headers',
  'delay',
  'drop',
] as const;

function rejectReplyBuilderResponseFields(responseData: IAsyncReplyResponse): void {
  const fields = responseData as { delay?: unknown; drop?: unknown };
  if (fields.delay !== undefined) {
    throw new OASMockValidationError({
      message: 'Reply response data does not accept "delay"; use withDelay() instead',
    });
  }
  if (fields.drop !== undefined) {
    throw new OASMockValidationError({
      message: 'Reply response data does not accept "drop"; use withDrop() instead',
    });
  }
}

/**
 * Builder for dynamic AsyncAPI reply examples. Created via
 * IAsyncChannel.onReply(); conditions select replies via request/message/
 * channel contexts, optionally combined with connection conditions on
 * WS/SignalR targets. Omitting conditions registers an unconditional reply.
 *
 * Prefer `IAsyncChannel.onReply()`; direct construction is low-level and
 * unsupported for most callers. Exported for backward compatibility.
 */
export class MockSDKAsyncReplyExample implements IAsyncReplyExample {
  private readonly conditions: TAsyncConditions = {};
  private delay?: TDurationString | TDurationMs;
  private drop?: TDropKind;
  private readonly sdk: IAsyncExampleRegistrar;
  private readonly channel: string;
  private readonly protocol: TAsyncProtocol;

  /**
   * Low-level constructor. Prefer `IAsyncChannel.onReply()`; direct
   * construction is low-level and unsupported for most callers.
   */
  constructor(sdk: IAsyncExampleRegistrar, channel: string, protocol: TAsyncProtocol) {
    this.sdk = validateAsyncExampleRegistrar(sdk);
    this.channel = assertRequiredString(
      channel,
      'Async channel address must be a non-empty string'
    );
    this.protocol = validateAsyncProtocol(protocol);
  }

  /**
   * Adds reply match conditions (full runtime-expression keys).
   */
  withConditions(conditions: TAsyncConditions): this {
    Object.assign(this.conditions, assertRecord<TAsyncConditions>(conditions, 'Async conditions'));
    return this;
  }

  /**
   * Delays the reply write after matching.
   */
  withDelay(timer: TDurationString | TDurationMs): this {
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
    return this.register(responseData, undefined);
  }

  /**
   * Registers a one-shot reply example (removed after first match).
   */
  respondWithOnce(responseData: IAsyncReplyResponse): Promise<string> {
    return this.register(responseData, true);
  }

  private async register(
    responseData: IAsyncReplyResponse,
    onceOverride: boolean | undefined
  ): Promise<string> {
    const data = assertRecord<IAsyncReplyResponse>(responseData, 'Response data');
    assertKnownKeys(
      data as unknown as Record<string, unknown>,
      REPLY_RESPONSE_DATA_KEYS,
      'reply response data key'
    );
    rejectReplyBuilderResponseFields(data);
    const conditions = Object.keys(this.conditions).length > 0 ? { ...this.conditions } : undefined;

    return this.sdk.addAsyncExample({
      channel: this.channel,
      protocol: this.protocol,
      kind: 'reply',
      conditions,
      delay: this.delay,
      code: data.code,
      headers: data.headers,
      drop: this.drop,
      once: onceOverride ?? data.once,
      ttl: data.ttl,
      validate: data.validate,
      payload: data.body,
    });
  }
}
