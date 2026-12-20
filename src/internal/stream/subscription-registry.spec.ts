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
  Then it is reported present while registered and absent after removal
  */
  it('should track added and removed subscriptions', () => {
    const registry = new SubscriptionRegistry();
    const sub = subscription();

    registry.add(sub);
    expect(registry.size).toBe(1);
    expect(registry.hasSubscribers()).toBe(true);
    expect(registry.snapshot()).toEqual([sub]);

    expect(registry.remove(sub)).toBe(0);
    expect(registry.size).toBe(0);
    expect(registry.hasSubscribers()).toBe(false);
    expect(registry.snapshot()).toEqual([]);
  });

  /*
  Scenario: Returning a remaining count when one of several subscriptions is removed
  Given a registry holding two subscriptions
  When one subscription is removed
  Then the registry reports one remaining subscriber
  */
  it('should report the remaining subscriber count on removal', () => {
    const registry = new SubscriptionRegistry();
    const first = subscription();
    const second = subscription();
    registry.add(first);
    registry.add(second);

    expect(registry.remove(first)).toBe(1);
    expect(registry.hasSubscribers()).toBe(true);
    expect(registry.snapshot()).toEqual([second]);
  });

  /*
  Scenario: Returning snapshots isolated from registry mutations
  Given a registry holding one subscription
  When the returned snapshot is mutated
  Then the registry membership remains unchanged
  */
  it('should return snapshots isolated from registry mutations', () => {
    const registry = new SubscriptionRegistry();
    const sub = subscription();
    registry.add(sub);

    const snapshot = registry.snapshot();
    snapshot.length = 0;

    expect(registry.size).toBe(1);
    expect(registry.snapshot()).toEqual([sub]);
  });

  /*
  Scenario: Clearing all subscriptions during teardown
  Given a registry holding multiple subscriptions
  When clear is called
  Then no subscriptions remain and the registry reports no subscribers
  */
  it('should clear all subscriptions', () => {
    const registry = new SubscriptionRegistry();
    const first = subscription();
    const second = subscription();
    registry.add(first);
    registry.add(second);

    registry.clear();

    expect(registry.size).toBe(0);
    expect(registry.hasSubscribers()).toBe(false);
    expect(registry.snapshot()).toEqual([]);
  });
});
