import { resolveIntervalMs } from '../internal/duration';
import { assertRecord, assertRequiredString } from '../internal/guards';
import type { IAsyncChannelActions } from '../internal/ports';
import { validateAsyncChannelActions, validateAsyncProtocol } from '../internal/validation';
import type {
  IAsyncChannel,
  IAsyncReplyExample,
  IConsumer,
  IFireEventOptions,
  IPushMessageOptions,
  TAsyncProtocol,
  TDurationMs,
  TDurationString,
} from '../types';
import { MockSDKAsyncEventExample, MockSDKAsyncExample } from './mock-sdk-async-example';
import { MockSDKAsyncReplyExample } from './mock-sdk-async-reply';

/**
 * Facade bound to an AsyncAPI channel address (prefix included). Created via
 * MockSDK.asyncChannel(). Stateless: every call hits the server.
 *
 * Prefer `MockSDK.asyncChannel()`; direct construction is low-level and
 * unsupported for most callers. Exported for backward compatibility.
 */
export class MockSDKAsyncChannel implements IAsyncChannel {
  /**
   * Low-level constructor. Prefer `MockSDK.asyncChannel()`; direct
   * construction is low-level and unsupported for most callers.
   */
  constructor(
    private readonly sdk: IAsyncChannelActions,
    readonly channel: string,
    readonly protocol: TAsyncProtocol
  ) {
    validateAsyncChannelActions(sdk);
    assertRequiredString(channel, 'Async channel address must be a non-empty string');
    validateAsyncProtocol(protocol);
  }

  /**
   * Starts an event-driven example for the given event name (or a built-in
   * trigger). Returns a builder; finish with .push()/.pushOnce().
   */
  onEvent(event: string): MockSDKAsyncEventExample {
    return new MockSDKAsyncEventExample(this.sdk, this.channel, this.protocol, {
      kind: 'event',
      name: event,
    });
  }

  /**
   * Starts a periodically driven example that emits every `timer`.
   */
  onInterval(timer: TDurationString | TDurationMs): MockSDKAsyncExample {
    return new MockSDKAsyncExample(this.sdk, this.channel, this.protocol, {
      kind: 'interval',
      interval: resolveIntervalMs(timer),
    });
  }

  /**
   * Starts a dynamic reply example for this channel. Add reply-context
   * conditions (optional for an unconditional reply) and finish with
   * respondWith/respondWithOnce.
   */
  onReply(): IAsyncReplyExample {
    return new MockSDKAsyncReplyExample(this.sdk, this.channel, this.protocol);
  }

  /**
   * Instantly pushes a message to all consumers of this channel.
   */
  async push(payload: unknown, options?: Omit<IPushMessageOptions, 'payload'>): Promise<void> {
    const opts =
      options === undefined
        ? {}
        : assertRecord<Omit<IPushMessageOptions, 'payload'>>(options, 'Push message options');
    return this.sdk.pushToChannel(this.channel, { ...opts, payload });
  }

  /**
   * Fires a named event globally (same as MockSDK.fireEvent()). This call is
   * not scoped to the channel; use push() to target this channel's consumers.
   */
  fireEvent(name: string, opts: IFireEventOptions = {}): Promise<void> {
    return this.sdk.fireEvent(name, opts);
  }

  /**
   * Lists the currently connected consumers of this channel.
   */
  getConsumerList(): Promise<IConsumer[]> {
    return this.sdk.getConsumerList(this.channel);
  }
}
