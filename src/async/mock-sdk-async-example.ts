import { OASMockValidationError } from '../errors';
import { referencesEventContext } from '../internal/async-conditions';
import { resolveDelayMs } from '../internal/duration';
import type { MockSDK } from '../mock-sdk';
import {
  type IAsyncEventExample,
  type IAsyncExample,
  type IAsyncPushOptions,
  SDKEvent,
  type TAsyncConditions,
  type TAsyncProtocol,
  type TDuration,
} from '../types';

type AsyncTrigger = { kind: 'event'; name?: string } | { kind: 'interval'; interval: number };

function isWildcardIdentity(name: string | undefined): boolean {
  return name === undefined || name === SDKEvent.ANY;
}

/**
 * Base async example builder shared by event- and interval-driven examples.
 * Created via IAsyncChannel.onEvent()/onInterval().
 */
export class MockSDKAsyncExample implements IAsyncExample {
  protected readonly conditions: TAsyncConditions = {};
  protected delay?: TDuration;

  constructor(
    protected readonly sdk: MockSDK,
    protected readonly channel: string,
    protected readonly protocol: TAsyncProtocol,
    protected readonly trigger: AsyncTrigger
  ) {}

  /**
   * Adds match conditions (full runtime-expression keys). Not allowed on
   * interval examples (the server rejects a periodically driven example that
   * declares any match).
   */
  withConditions(conditions: TAsyncConditions): this {
    if (this.trigger.kind === 'interval') {
      throw new OASMockValidationError(
        'Interval examples are single-trigger and cannot have conditions'
      );
    }
    Object.assign(this.conditions, conditions);
    return this;
  }

  /**
   * Registers the example and returns its ID.
   */
  async push(payload: unknown, opts: IAsyncPushOptions = {}): Promise<string> {
    const conditions = this.toConditions();
    if (this.trigger.kind === 'event' && !referencesEventContext(conditions)) {
      throw new OASMockValidationError(
        'Event examples require an event-context condition (e.g. {$event.name}, {$event.data}, or {$event.<field>})'
      );
    }
    return this.sdk.addAsyncExample({
      channel: this.channel,
      protocol: this.protocol,
      conditions,
      interval: this.trigger.kind === 'interval' ? this.trigger.interval : undefined,
      delay: this.delay !== undefined ? resolveDelayMs(this.delay) : undefined,
      once: opts.once,
      ttl: opts.ttl,
      validate: opts.validate,
      payload,
    });
  }

  /**
   * Merges user conditions with the event identity (when pinned). A wildcard
   * identity adds no identity pin; validation requires event-context conditions.
   */
  protected toConditions(): TAsyncConditions | undefined {
    const conditions = { ...this.conditions };
    if (this.trigger.kind === 'event' && !isWildcardIdentity(this.trigger.name)) {
      conditions['{$event.name}'] = this.trigger.name as string;
    }
    return Object.keys(conditions).length > 0 ? conditions : undefined;
  }
}

/**
 * Event-driven async example builder with delay and one-shot helpers.
 * Created via IAsyncChannel.onEvent().
 */
export class MockSDKAsyncEventExample extends MockSDKAsyncExample implements IAsyncEventExample {
  /**
   * Delays emission after the event fires.
   */
  withDelay(timer: TDuration): this {
    this.delay = timer;
    return this;
  }

  /**
   * Registers a one-shot event-driven example (removed after first delivery).
   */
  async pushOnce(payload: unknown, opts: Omit<IAsyncPushOptions, 'once'> = {}): Promise<string> {
    return this.push(payload, { ...opts, once: true });
  }
}
