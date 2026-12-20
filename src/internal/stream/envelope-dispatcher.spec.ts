import { describe, expect, it, vi } from 'vitest';
import type { IManageEnvelope } from '../../types';
import { EnvelopeDispatcher } from './envelope-dispatcher';
import type { INormalizedStreamFilters } from './filter-normalize';
import type { IStreamSubscription, StreamHandler } from './subscription-registry';
import { SubscriptionRegistry } from './subscription-registry';

function pushEnvelope(channel: string): IManageEnvelope {
  return { type: 'push', push: { channel } };
}

function subscribe(
  registry: SubscriptionRegistry,
  filters: INormalizedStreamFilters,
  handler: StreamHandler
): IStreamSubscription {
  const subscription: IStreamSubscription = { filters, handler, active: false };
  registry.add(subscription);
  return subscription;
}

function setup(): {
  registry: SubscriptionRegistry;
  notifyError: ReturnType<typeof vi.fn>;
  dispatcher: EnvelopeDispatcher;
} {
  const registry = new SubscriptionRegistry();
  const notifyError = vi.fn();
  const dispatcher = new EnvelopeDispatcher({ registry, notifyError });
  return { registry, notifyError, dispatcher };
}

describe('EnvelopeDispatcher', () => {
  /*
  Scenario: Routing asynchronous handler rejections to the error hook
  Given two push subscribers where the first handler rejects asynchronously
  When a push envelope is dispatched
  Then the second subscriber receives the frame and the rejection is reported
  */
  it('should route async handler rejections and continue delivery', async () => {
    const { registry, notifyError, dispatcher } = setup();
    subscribe(registry, { types: ['push'] }, async () => {
      throw new Error('async boom');
    });
    const otherHandler = vi.fn();
    subscribe(registry, { types: ['push'] }, otherHandler);
    const envelope = pushEnvelope('c');

    dispatcher.dispatch(envelope);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(otherHandler).toHaveBeenCalledWith(envelope);
    expect(notifyError).toHaveBeenCalledWith(expect.objectContaining({ message: 'async boom' }));
  });

  /*
  Scenario: Isolating synchronous handler exceptions during dispatch
  Given two push subscriptions where the first handler throws synchronously
  When a push envelope is dispatched
  Then the error is reported and the second subscriber still receives the frame
  */
  it('should isolate synchronous handler exceptions and keep dispatching', () => {
    const { registry, notifyError, dispatcher } = setup();
    const secondHandler = vi.fn();
    subscribe(registry, { types: ['push'] }, () => {
      throw new Error('sync boom');
    });
    subscribe(registry, { types: ['push'] }, secondHandler);
    const envelope = pushEnvelope('c');

    dispatcher.dispatch(envelope);

    expect(secondHandler).toHaveBeenCalledWith(envelope);
    expect(notifyError).toHaveBeenCalledWith(expect.objectContaining({ message: 'sync boom' }));
  });

  /*
  Scenario: Dispatching only to subscriptions matching real envelope filters
  Given push and event subscriptions registered on the same registry
  When a push envelope is dispatched
  Then only the matching push subscriber receives it
  */
  it('should dispatch to matching subscriptions using real filter matching', () => {
    const { registry, dispatcher } = setup();
    const pushHandler = vi.fn();
    const eventHandler = vi.fn();
    subscribe(registry, { types: ['push'] }, pushHandler);
    subscribe(registry, { types: ['event'] }, eventHandler);
    const envelope = pushEnvelope('orders');

    dispatcher.dispatch(envelope);

    expect(pushHandler).toHaveBeenCalledWith(envelope);
    expect(eventHandler).not.toHaveBeenCalled();
  });
});
