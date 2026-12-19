import { describe, expect, it } from 'vitest';
import type { INormalizedStreamFilters } from './filter-normalize';
import { buildStreamQuery } from './filter-query';

describe('stream filter query projection', () => {
  /*
  Scenario: Projecting a single response subscription
  Given a response filter constrained to GET requests
  When buildStreamQuery builds the connect query
  Then response and request capture types plus the method filter are sent
  */
  it('should add request capture for a response subscription', () => {
    const filters: INormalizedStreamFilters = { types: ['response'], methods: ['GET'] };

    const query = buildStreamQuery(filters);

    expect(query).toBe('types=response.*,request.*&methods=GET');
  });

  /*
  Scenario: Capturing request context for example subscriptions
  Given an example subscription
  When buildStreamQuery builds the connect query
  Then request envelopes are included for correlated context
  */
  it('should add request capture for an example subscription', () => {
    const filters: INormalizedStreamFilters = { types: ['example'] };

    const query = buildStreamQuery(filters);

    expect(query).toBe('types=example.*,request.*');
  });

  /*
  Scenario: Avoiding duplicate request capture
  Given a subscription that already includes request types
  When buildStreamQuery builds the connect query
  Then request.* is not duplicated
  */
  it('should not duplicate request capture when already subscribed', () => {
    const filters: INormalizedStreamFilters = { types: ['request', 'response'] };

    const query = buildStreamQuery(filters);

    expect(query).toBe('types=request.*,response.*');
  });

  /*
  Scenario: Keeping non-request subscriptions unchanged
  Given a push-only subscription
  When buildStreamQuery builds the connect query
  Then no request capture parameter is injected
  */
  it('should not capture requests for push subscriptions', () => {
    const filters: INormalizedStreamFilters = { types: ['push'] };

    const query = buildStreamQuery(filters);

    expect(query).toBe('types=push');
  });

  /*
  Scenario: Scoping a control-only subscription query
  Given only a subscribed control-frame subscription
  When buildStreamQuery builds the connect query
  Then the query selects only the subscribed control frame
  */
  it('should scope control-only subscriptions to subscribed', () => {
    const filters: INormalizedStreamFilters = { types: ['subscribed'] };

    const query = buildStreamQuery(filters);

    expect(query).toBe('types=subscribed');
  });

  /*
  Scenario: Projecting event name and type filters
  Given an event subscription constrained by name and type
  When buildStreamQuery builds the connect query
  Then events are encoded before the event type filter
  */
  it('should project event names and types', () => {
    const filters: INormalizedStreamFilters = {
      types: ['event'],
      events: ['user.created'],
    };

    const query = buildStreamQuery(filters);

    expect(query).toBe('events=user.created&types=event');
  });

  /*
  Scenario: Preserving encoded channel values
  Given a channel filter containing a slash
  When buildStreamQuery builds the connect query
  Then the channel value is URI encoded
  */
  it('should preserve encoded channel values', () => {
    const filters: INormalizedStreamFilters = {
      types: ['push'],
      channels: ['orders/eu'],
    };

    const query = buildStreamQuery(filters);

    expect(query).toBe('types=push&channels=orders%2Feu');
  });

  /*
  Scenario: Encoding field-map filters
  Given body and query field filters
  When buildStreamQuery builds the connect query
  Then each field is emitted as an encoded parameter
  */
  it('should encode body and query field filters', () => {
    const filters: INormalizedStreamFilters = {
      types: ['request'],
      bodyFields: { 'user.name': ['Ada'] },
      queryFields: { page: ['1', '2'] },
    };

    const query = buildStreamQuery(filters);

    expect(query).toBe('types=request.*&body.user.name=Ada&query.page=1,2');
  });

  /*
  Scenario: Recognizing patterns that cover request.accepted
  Given a response subscription whose types already match request.accepted exactly or via glob
  When buildStreamQuery builds the connect query
  Then request.* capture is not injected
  */
  it.each([
    ['request.accepted', 'request.accepted'],
    ['request.*', 'request.*'],
    ['request.a*', 'request.a*'],
    ['request*', 'request*'],
  ])('should not inject request capture for %s', (pattern, expected) => {
    const filters: INormalizedStreamFilters = { types: ['response', pattern] };

    const query = buildStreamQuery(filters);

    expect(query).toBe(`types=response.*,${expected}`);
  });

  /*
  Scenario: Injecting request capture for non-request.accepted patterns
  Given a response subscription with a request type pattern that does not cover request.accepted
  When buildStreamQuery builds the connect query
  Then request.* capture is still injected for correlated context
  */
  it('should inject request capture for non-covering request patterns', () => {
    const filters: INormalizedStreamFilters = { types: ['response', 'request.other'] };

    const query = buildStreamQuery(filters);

    expect(query).toBe('types=response.*,request.other,request.*');
  });
});
