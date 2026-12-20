import { describe, expect, it } from 'vitest';
import type { IStreamSubscription } from './subscription-registry';
import { SubscriptionRegistry } from './subscription-registry';

function subscription(handler = (): void => {}): IStreamSubscription {
  return { filters: {}, handler, active: false };
}

describe('SubscriptionRegistry', () => {
  /*
  Scenario: Adding and removing a subscription
  Given an empty subscription registry
  When a subscription is added and then removed
  Then it is active while registered and inactive after removal
  */
  it('should add and remove subscriptions with active flags', () => {
    const registry = new SubscriptionRegistry();
    const sub = subscription();

    registry.add(sub);
    expect(sub.active).toBe(true);
    expect(registry.snapshot()).toEqual([sub]);

    expect(registry.remove(sub)).toBe(0);
    expect(sub.active).toBe(false);
    expect(registry.hasSubscribers()).toBe(false);
  });

  /*
  Scenario: Clearing all subscriptions during teardown
  Given a registry holding multiple active subscriptions with pending replays
  When clear is called
  Then every subscription is marked inactive and pending replays are cleared
  */
  it('should deactivate all subscriptions and clear pending replays', () => {
    const registry = new SubscriptionRegistry();
    const first = subscription();
    const second = subscription();
    first.pendingReplay = Symbol('replay');
    second.pendingReplay = Symbol('replay');
    registry.add(first);
    registry.add(second);

    registry.clear();

    expect(registry.size).toBe(0);
    expect(first.active).toBe(false);
    expect(second.active).toBe(false);
    expect(first.pendingReplay).toBeUndefined();
    expect(second.pendingReplay).toBeUndefined();
  });
});
