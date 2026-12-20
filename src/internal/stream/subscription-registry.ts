import type { IManageEnvelope } from '../../types';
import type { INormalizedStreamFilters } from './filter-normalize';

export type StreamHandler = (envelope: IManageEnvelope) => unknown;

export interface IStreamSubscription {
  filters: INormalizedStreamFilters;
  handler: StreamHandler;
  active: boolean;
  pendingReplay?: symbol;
}

/**
 * Owns the active subscriptions for one filter-set connection. Clearing the
 * registry deactivates every subscription and drops pending replays reliably.
 */
export class SubscriptionRegistry {
  private readonly subscriptions: IStreamSubscription[] = [];

  get size(): number {
    return this.subscriptions.length;
  }

  add(subscription: IStreamSubscription): void {
    subscription.active = true;
    this.subscriptions.push(subscription);
  }

  remove(subscription: IStreamSubscription): number {
    subscription.active = false;
    subscription.pendingReplay = undefined;
    const index = this.subscriptions.indexOf(subscription);
    if (index >= 0) this.subscriptions.splice(index, 1);
    return this.subscriptions.length;
  }

  snapshot(): IStreamSubscription[] {
    return [...this.subscriptions];
  }

  hasSubscribers(): boolean {
    return this.subscriptions.length > 0;
  }

  clear(): void {
    for (const subscription of this.subscriptions) {
      subscription.active = false;
      subscription.pendingReplay = undefined;
    }
    this.subscriptions.length = 0;
  }
}
