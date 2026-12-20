import { describe, expect, it } from 'vitest';
import type { INormalizedStreamFilters } from './filter-normalize';
import { buildStreamQuery } from './filter-query';

const REQUEST_TYPE = 'request';
const RESPONSE_TYPE = 'response';
const EXAMPLE_TYPE = 'example';
const PUSH_TYPE = 'push';
const EVENT_TYPE = 'event';
const SUBSCRIBED_TYPE = 'subscribed';
const REQUEST_CAPTURE_TYPE = 'request.*';
const RESPONSE_CAPTURE_TYPE = 'response.*';
const EXAMPLE_CAPTURE_TYPE = 'example.*';
const REQUEST_OTHER_TYPE = 'request.other';
const USER_EVENT_NAME = 'user.created';
const CHANNEL_NAME = 'orders/eu';
const BODY_FIELD = 'user.name';
const BODY_VALUE = 'Ada';
const QUERY_FIELD = 'page';

function typesQuery(...types: string[]): string {
  return `types=${types.join(',')}`;
}

describe('stream filter query projection', () => {
  /*
  Scenario: Projecting a single response subscription
  Given a response filter constrained to GET requests
  When buildStreamQuery builds the connect query
  Then response and request capture types plus the method filter are sent
  */
  it('should add request capture for a response subscription', () => {
    const filters: INormalizedStreamFilters = {
      types: [RESPONSE_TYPE],
      methods: ['GET'],
    };

    const query = buildStreamQuery(filters);

    expect(query).toBe(`${typesQuery(RESPONSE_CAPTURE_TYPE, REQUEST_CAPTURE_TYPE)}&methods=GET`);
  });

  /*
  Scenario: Capturing request context for example subscriptions
  Given an example subscription
  When buildStreamQuery builds the connect query
  Then request envelopes are included for correlated context
  */
  it('should add request capture for an example subscription', () => {
    const filters: INormalizedStreamFilters = { types: [EXAMPLE_TYPE] };

    const query = buildStreamQuery(filters);

    expect(query).toBe(typesQuery(EXAMPLE_CAPTURE_TYPE, REQUEST_CAPTURE_TYPE));
  });

  /*
  Scenario: Avoiding duplicate request capture
  Given a subscription that already includes request types
  When buildStreamQuery builds the connect query
  Then request.* is not duplicated
  */
  it('should not duplicate request capture when already subscribed', () => {
    const filters: INormalizedStreamFilters = { types: [REQUEST_TYPE, RESPONSE_TYPE] };

    const query = buildStreamQuery(filters);

    expect(query).toBe(typesQuery(REQUEST_CAPTURE_TYPE, RESPONSE_CAPTURE_TYPE));
  });

  /*
  Scenario: Keeping non-request subscriptions unchanged
  Given a push-only subscription
  When buildStreamQuery builds the connect query
  Then no request capture parameter is injected
  */
  it('should not capture requests for push subscriptions', () => {
    const filters: INormalizedStreamFilters = { types: [PUSH_TYPE] };

    const query = buildStreamQuery(filters);

    expect(query).toBe(typesQuery(PUSH_TYPE));
  });

  /*
  Scenario: Scoping a control-only subscription query
  Given only a subscribed control-frame subscription
  When buildStreamQuery builds the connect query
  Then the query selects only the subscribed control frame
  */
  it('should scope control-only subscriptions to subscribed', () => {
    const filters: INormalizedStreamFilters = { types: [SUBSCRIBED_TYPE] };

    const query = buildStreamQuery(filters);

    expect(query).toBe(typesQuery(SUBSCRIBED_TYPE));
  });

  /*
  Scenario: Projecting event name and type filters
  Given an event subscription constrained by name and type
  When buildStreamQuery builds the connect query
  Then events are encoded before the event type filter
  */
  it('should project event names and types', () => {
    const filters: INormalizedStreamFilters = {
      types: [EVENT_TYPE],
      events: [USER_EVENT_NAME],
    };

    const query = buildStreamQuery(filters);

    expect(query).toBe(`events=${USER_EVENT_NAME}&${typesQuery(EVENT_TYPE)}`);
  });

  /*
  Scenario: Preserving encoded channel values
  Given a channel filter containing a slash
  When buildStreamQuery builds the connect query
  Then the channel value is URI encoded
  */
  it('should preserve encoded channel values', () => {
    const filters: INormalizedStreamFilters = {
      types: [PUSH_TYPE],
      channels: [CHANNEL_NAME],
    };

    const query = buildStreamQuery(filters);

    expect(query).toBe(`${typesQuery(PUSH_TYPE)}&channels=${encodeURIComponent(CHANNEL_NAME)}`);
  });

  /*
  Scenario: Encoding field-map filters
  Given body and query field filters
  When buildStreamQuery builds the connect query
  Then each field is emitted as an encoded parameter
  */
  it('should encode body and query field filters', () => {
    const filters: INormalizedStreamFilters = {
      types: [REQUEST_TYPE],
      bodyFields: { [BODY_FIELD]: [BODY_VALUE] },
      queryFields: { [QUERY_FIELD]: ['1', '2'] },
    };

    const query = buildStreamQuery(filters);

    expect(query).toBe(
      `${typesQuery(REQUEST_CAPTURE_TYPE)}&body.${BODY_FIELD}=${BODY_VALUE}&query.${QUERY_FIELD}=1,2`
    );
  });

  /*
  Scenario: Recognizing patterns that cover request.accepted
  Given a response subscription whose types already match request.accepted exactly or via glob
  When buildStreamQuery builds the connect query
  Then request.* capture is not injected
  */
  it.each([
    ['request.accepted', 'request.accepted'],
    [REQUEST_CAPTURE_TYPE, REQUEST_CAPTURE_TYPE],
    ['request.a*', 'request.a*'],
    ['request*', 'request*'],
  ])('should not inject request capture for %s', (pattern, expectedPattern) => {
    const filters: INormalizedStreamFilters = { types: [RESPONSE_TYPE, pattern] };

    const query = buildStreamQuery(filters);

    expect(query).toBe(typesQuery(RESPONSE_CAPTURE_TYPE, expectedPattern));
  });

  /*
  Scenario: Injecting request capture for non-request.accepted patterns
  Given a response subscription with a request type pattern that does not cover request.accepted
  When buildStreamQuery builds the connect query
  Then request.* capture is still injected for correlated context
  */
  it('should inject request capture for non-covering request patterns', () => {
    const filters: INormalizedStreamFilters = {
      types: [RESPONSE_TYPE, REQUEST_OTHER_TYPE],
    };

    const query = buildStreamQuery(filters);

    expect(query).toBe(typesQuery(RESPONSE_CAPTURE_TYPE, REQUEST_OTHER_TYPE, REQUEST_CAPTURE_TYPE));
  });
});
