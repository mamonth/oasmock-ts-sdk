import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { IManageEnvelope } from '../../types';
import { EnvelopeDispatcher } from './envelope-dispatcher';
import type { IStreamSubscription } from './subscription-registry';
import { SubscriptionRegistry } from './subscription-registry';

const { mockMatchesStreamFilters, mockMatchesSubscribedFilter } = vi.hoisted(() => ({
  mockMatchesStreamFilters: vi.fn(),
  mockMatchesSubscribedFilter: vi.fn(),
}));

vi.mock('./filter-match', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./filter-match')>();
  return {
    ...actual,
    matchesStreamFilters: mockMatchesStreamFilters,
    matchesSubscribedFilter: mockMatchesSubscribedFilter,
  };
});

function pushEnvelope(channel: string): IManageEnvelope {
  return { type: 'push', push: { channel } };
}

beforeEach(() => {
  mockMatchesStreamFilters.mockReset();
  mockMatchesSubscribedFilter.mockReset();
  mockMatchesStreamFilters.mockReturnValue(true);
  mockMatchesSubscribedFilter.mockReturnValue(true);
});

describe('EnvelopeDispatcher', () => {
  /*
  Scenario: Routing asynchronous handler rejections to the error hook
  Given two push subscribers where the first handler rejects asynchronously
  When a push envelope is dispatched
  Then the second subscriber receives the frame and the rejection is reported
  */
  it('should route async handler rejections and continue delivery', async () => {
    const registry = new SubscriptionRegistry();
    const notifyError = vi.fn();
    const dispatcher = new EnvelopeDispatcher({ registry, notifyError });
    const rejecting: IStreamSubscription = {
      filters: { types: ['push'] },
      handler: async () => {
        throw new Error('async boom');
      },
      active: true,
    };
    const otherHandler = vi.fn();
    const other: IStreamSubscription = {
      filters: { types: ['push'] },
      handler: otherHandler,
      active: true,
    };
    registry.add(rejecting);
    registry.add(other);

    dispatcher.dispatch(pushEnvelope('c'));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(otherHandler).toHaveBeenCalledTimes(1);
    expect(notifyError).toHaveBeenCalledWith(expect.objectContaining({ message: 'async boom' }));
  });

  /*
  Scenario: Isolating matching exceptions during dispatch
  Given two push subscriptions where the matcher throws for the first match
  When a push envelope is dispatched
  Then the matching error is reported and the second subscriber still receives the frame
  */
  it('should isolate matching exceptions and keep dispatching', () => {
    const registry = new SubscriptionRegistry();
    const notifyError = vi.fn();
    const dispatcher = new EnvelopeDispatcher({ registry, notifyError });
    const firstHandler = vi.fn();
    const secondHandler = vi.fn();
    registry.add({
      filters: { types: ['push'] },
      handler: firstHandler,
      active: true,
    });
    registry.add({
      filters: { types: ['push'] },
      handler: secondHandler,
      active: true,
    });
    mockMatchesStreamFilters.mockImplementationOnce(() => {
      throw new Error('match boom');
    });

    dispatcher.dispatch(pushEnvelope('c'));

    expect(firstHandler).not.toHaveBeenCalled();
    expect(secondHandler).toHaveBeenCalledTimes(1);
    expect(notifyError).toHaveBeenCalledWith(expect.objectContaining({ message: 'match boom' }));
  });
});
