import { toError } from '../../errors';
import type { IManageEnvelope } from '../../types';
import { extractEnvelopeOwnRequestContext, extractEnvelopeRequestId } from './envelope-metadata';
import { matchesStreamFilters, matchesSubscribedFilter, StreamFilterMatcher } from './filter-match';
import type { INormalizedStreamRequestContext } from './request-context-cache';
import { RequestContextCache } from './request-context-cache';
import type { IStreamSubscription, SubscriptionRegistry } from './subscription-registry';

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    typeof (value as { then?: unknown }).then === 'function'
  );
}

export interface IEnvelopeDispatcherOptions {
  readonly registry: SubscriptionRegistry;
  readonly notifyError: (error: Error) => void;
}

/**
 * Dispatches parsed envelopes to active subscriptions, owns correlated
 * request-context retention and subscribed-frame replay ordering, and isolates
 * synchronous or asynchronous subscriber failures.
 */
export class EnvelopeDispatcher {
  private readonly requestContexts = new RequestContextCache();
  private readonly matcher = new StreamFilterMatcher();
  private latestSubscribed?: IManageEnvelope;

  constructor(private readonly options: IEnvelopeDispatcherOptions) {}

  reset(): void {
    this.latestSubscribed = undefined;
    this.requestContexts.clear();
  }

  scheduleSubscribedReplay(subscription: IStreamSubscription): void {
    const envelope = this.latestSubscribed;
    if (!envelope) return;
    if (!matchesSubscribedFilter(subscription.filters, this.matcher)) return;

    const token = Symbol('subscribed-replay');
    subscription.pendingReplay = token;
    queueMicrotask(() => {
      if (subscription.pendingReplay !== token) return;
      subscription.pendingReplay = undefined;
      if (!subscription.active || this.latestSubscribed !== envelope) return;
      this.invokeHandler(subscription, envelope);
    });
  }

  dispatch(envelope: IManageEnvelope): void {
    const requestId = extractEnvelopeRequestId(envelope);
    const context = extractEnvelopeOwnRequestContext(envelope);
    if (requestId !== undefined && context !== undefined) {
      this.requestContexts.remember(requestId, context);
    }

    const lookup = (id: string | undefined) => this.requestContexts.lookupNormalized(id);

    try {
      const subscriptions = this.options.registry.snapshot();
      if (envelope.type === 'subscribed') {
        this.latestSubscribed = envelope;
        for (const subscription of subscriptions) {
          if (!subscription.active) continue;
          this.dispatchControl(subscription, envelope);
        }
        return;
      }

      for (const subscription of subscriptions) {
        if (!subscription.active) continue;
        this.dispatchMatched(subscription, envelope, lookup);
      }
    } finally {
      if (envelope.type === 'response' && requestId !== undefined) {
        this.requestContexts.delete(requestId);
      }
    }
  }

  private dispatchControl(subscription: IStreamSubscription, envelope: IManageEnvelope): void {
    try {
      if (!matchesSubscribedFilter(subscription.filters, this.matcher)) return;
      subscription.pendingReplay = undefined;
      this.invokeHandler(subscription, envelope);
    } catch (error) {
      this.options.notifyError(toError(error));
    }
  }

  private dispatchMatched(
    subscription: IStreamSubscription,
    envelope: IManageEnvelope,
    lookup: (requestId: string | undefined) => INormalizedStreamRequestContext | undefined
  ): void {
    try {
      if (matchesStreamFilters(subscription.filters, envelope, lookup, this.matcher)) {
        this.invokeHandler(subscription, envelope);
      }
    } catch (error) {
      this.options.notifyError(toError(error));
    }
  }

  private invokeHandler(subscription: IStreamSubscription, envelope: IManageEnvelope): void {
    try {
      const result = subscription.handler(envelope);
      if (isThenable(result)) {
        void Promise.resolve(result).catch((error) => {
          this.options.notifyError(toError(error));
        });
      }
    } catch (error) {
      this.options.notifyError(toError(error));
    }
  }
}
