import { OASMockValidationError } from '../errors';
import { assertEventContextPresent } from '../internal/async-conditions';
import { ASYNC_REQUEST_MESSAGES } from '../internal/async-request';
import { resolveIntervalMs } from '../internal/duration';
import { assertKnownKeys, assertRecord, assertRequiredString } from '../internal/guards';
import type { IAsyncExampleRegistrar } from '../internal/ports';
import {
  validateAsyncExampleRegistrar,
  validateAsyncProtocol,
  validateOptionalBoolean,
} from '../internal/validation';
import {
  type IAsyncEventExample,
  type IAsyncExample,
  type IAsyncPushOptions,
  SDKEvent,
  type TAsyncConditions,
  type TAsyncProtocol,
  type TDurationMs,
  type TDurationString,
} from '../types';

const ASYNC_PUSH_OPTION_KEYS = ['ttl', 'validate', 'once', 'code', 'headers', 'drop'] as const;

export type AsyncTrigger =
  | { kind: 'event'; name?: string }
  | { kind: 'interval'; interval: number };

function isWildcardIdentity(name: string | undefined): boolean {
  return name === undefined || name === SDKEvent.ANY;
}

function validateAsyncTrigger(value: unknown): AsyncTrigger {
  const trigger = assertRecord<Record<string, unknown>>(value, 'Async example trigger');
  if (trigger.kind === 'event') {
    if (trigger.name !== undefined) {
      assertRequiredString(
        trigger.name,
        'Async example event trigger name must be a non-empty string'
      );
    }
    return { kind: 'event', name: trigger.name as string | undefined };
  }
  if (trigger.kind === 'interval') {
    if (typeof trigger.interval !== 'number') {
      throw new OASMockValidationError({
        message: 'Async example interval trigger must be a positive whole number of milliseconds',
      });
    }
    return { kind: 'interval', interval: resolveIntervalMs(trigger.interval) };
  }
  throw new OASMockValidationError({
    message: `Invalid async example trigger kind: ${String(trigger.kind)}`,
  });
}

function assertEventTrigger(trigger: AsyncTrigger): void {
  if (trigger.kind !== 'event') {
    throw new OASMockValidationError({
      message: 'MockSDKAsyncEventExample requires an event trigger',
    });
  }
}

/**
 * Base async example builder shared by event- and interval-driven examples.
 * Created via IAsyncChannel.onEvent()/onInterval().
 *
 * Prefer `IAsyncChannel.onEvent()` / `IAsyncChannel.onInterval()`; direct
 * construction is low-level and unsupported for most callers. Exported for
 * backward compatibility.
 */
export class MockSDKAsyncExample implements IAsyncExample {
  protected readonly conditions: TAsyncConditions = {};
  protected delay?: TDurationString | TDurationMs;
  protected readonly sdk: IAsyncExampleRegistrar;
  protected readonly channel: string;
  protected readonly protocol: TAsyncProtocol;
  protected readonly trigger: AsyncTrigger;

  /**
   * Low-level constructor. Prefer `IAsyncChannel.onEvent()` or
   * `IAsyncChannel.onInterval()`; direct construction is low-level and
   * unsupported for most callers.
   */
  constructor(
    sdk: IAsyncExampleRegistrar,
    channel: string,
    protocol: TAsyncProtocol,
    trigger: AsyncTrigger
  ) {
    this.sdk = validateAsyncExampleRegistrar(sdk);
    this.channel = assertRequiredString(
      channel,
      'Async channel address must be a non-empty string'
    );
    this.protocol = validateAsyncProtocol(protocol);
    this.trigger = validateAsyncTrigger(trigger);
  }

  /**
   * Adds match conditions (full runtime-expression keys). Not allowed on
   * interval examples (the server rejects a periodically driven example that
   * declares any match).
   */
  withConditions(conditions: TAsyncConditions): this {
    if (this.trigger.kind === 'interval') {
      throw new OASMockValidationError({
        message: ASYNC_REQUEST_MESSAGES.intervalConditionsUnsupported,
      });
    }
    Object.assign(this.conditions, assertRecord<TAsyncConditions>(conditions, 'Async conditions'));
    return this;
  }

  /**
   * Registers the example and returns its ID.
   */
  async push(payload: unknown, opts: IAsyncPushOptions = {}): Promise<string> {
    const options = assertRecord<IAsyncPushOptions & { drop?: unknown }>(
      opts,
      'Async push options'
    );
    assertKnownKeys(
      options as unknown as Record<string, unknown>,
      ASYNC_PUSH_OPTION_KEYS,
      'async push option key'
    );
    if (options.drop !== undefined) {
      throw new OASMockValidationError({
        message: ASYNC_REQUEST_MESSAGES.dropEmissionUnsupported,
      });
    }
    const conditions = this.toConditions();
    if (this.trigger.kind === 'event') {
      assertEventContextPresent(conditions);
    }
    return this.sdk.addAsyncExample({
      channel: this.channel,
      protocol: this.protocol,
      kind: this.trigger.kind === 'event' ? 'event' : 'interval',
      conditions,
      interval: this.trigger.kind === 'interval' ? this.trigger.interval : undefined,
      delay: this.delay,
      ...(options.code !== undefined ? { code: options.code } : {}),
      ...(options.headers !== undefined ? { headers: options.headers } : {}),
      once: options.once,
      ttl: options.ttl,
      validate: options.validate,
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
 *
 * Prefer `IAsyncChannel.onEvent()`; direct construction is low-level and
 * unsupported for most callers. Exported for backward compatibility.
 */
export class MockSDKAsyncEventExample extends MockSDKAsyncExample implements IAsyncEventExample {
  /**
   * Low-level constructor. Prefer `IAsyncChannel.onEvent()`; direct
   * construction is low-level and unsupported for most callers.
   */
  constructor(
    sdk: IAsyncExampleRegistrar,
    channel: string,
    protocol: TAsyncProtocol,
    trigger: AsyncTrigger
  ) {
    super(sdk, channel, protocol, trigger);
    assertEventTrigger(this.trigger);
  }

  /**
   * Delays emission after the event fires.
   */
  withDelay(timer: TDurationString | TDurationMs): this {
    this.delay = timer;
    return this;
  }

  /**
   * Registers a one-shot event-driven example (removed after first delivery).
   */
  async pushOnce(payload: unknown, opts: Omit<IAsyncPushOptions, 'once'> = {}): Promise<string> {
    const options = assertRecord<IAsyncPushOptions>(opts, 'Async push options');
    validateOptionalBoolean(options.once, 'Async push once');
    return this.push(payload, { ...options, once: true });
  }
}
