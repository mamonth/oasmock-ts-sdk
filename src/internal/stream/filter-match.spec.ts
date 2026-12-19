import { describe, expect, it } from 'vitest';
import type { IManageEnvelope, TProtocol } from '../../types';
import { extractEnvelopeOwnRequestContext, extractEnvelopeRequestId } from './envelope-metadata';
import { matchesStreamFilters } from './filter-match';
import type { INormalizedStreamFilters } from './filter-normalize';

function responseEnvelope(requestId: string, statusCode = 200): IManageEnvelope {
  return {
    type: 'response',
    response: { action: 'sent', requestId, statusCode },
  };
}

function requestEnvelope(
  requestId: string,
  request: Partial<{
    method: string;
    path: string;
    resolvedPath: string;
    protocol: TProtocol;
    query: string;
    body: unknown;
    rawBody: string;
  }>
): IManageEnvelope {
  return {
    type: 'request',
    request: { action: 'accepted', requestId, ...request },
  };
}

describe('stream filter matching', () => {
  /*
  Scenario: Matching response request filters against correlated context
  Given a POST response filter and a GET request context
  When matchesStreamFilters evaluates the response
  Then the non-matching response is rejected
  */
  it('should reject responses whose correlated request does not match', () => {
    const filters: INormalizedStreamFilters = { types: ['response'], methods: ['POST'] };
    const envelope = responseEnvelope('r1');

    const matched = matchesStreamFilters(filters, envelope, (id) =>
      id === 'r1' ? { method: 'GET' } : undefined
    );

    expect(matched).toBe(false);
  });

  /*
  Scenario: Matching path, body and query request filters
  Given request filters for path, body field and query field
  When matchesStreamFilters evaluates correlated responses
  Then only fully matching contexts are accepted
  */
  it('should match correlated path, body and query filters', () => {
    const filters: INormalizedStreamFilters = {
      types: ['response'],
      paths: ['/users'],
      pathGlobs: ['/users/*'],
      bodyFields: { kind: ['admin'] },
      queryFields: { page: ['2'] },
    };
    const envelope = responseEnvelope('r1');
    const matchingContext = {
      method: 'GET',
      path: '/users',
      resolvedPath: '/users/42',
      query: 'page=2',
      body: { kind: 'admin' },
    };
    const wrongContext = { ...matchingContext, query: 'page=3' };
    const lookup = (id: string | undefined) =>
      id === 'r1' ? matchingContext : id === 'r2' ? wrongContext : undefined;

    expect(matchesStreamFilters(filters, envelope, lookup)).toBe(true);
    expect(matchesStreamFilters(filters, responseEnvelope('r2'), lookup)).toBe(false);
  });

  /*
  Scenario: Matching a body field key with an escaped literal dot
  Given a body field filter whose key escapes a literal dot
  When the request body contains that literal dotted key
  Then the envelope matches and a nested path does not substitute for it
  */
  it('should match escaped literal dots in body field paths', () => {
    const filters: INormalizedStreamFilters = {
      types: ['request'],
      bodyFields: { 'a\\.b': ['1'] },
    };
    const literalEnvelope = requestEnvelope('r1', { body: { 'a.b': '1' } });
    const nestedEnvelope = requestEnvelope('r2', { body: { a: { b: '1' } } });

    expect(matchesStreamFilters(filters, literalEnvelope, () => undefined)).toBe(true);
    expect(matchesStreamFilters(filters, nestedEnvelope, () => undefined)).toBe(false);
  });

  /*
  Scenario: Matching nested body field paths
  Given a dotted body field filter without escapes
  When the request body contains the nested field value
  Then the envelope matches
  */
  it('should match nested body field paths', () => {
    const filters: INormalizedStreamFilters = {
      types: ['request'],
      bodyFields: { 'user.name': ['Ada'] },
    };
    const envelope = requestEnvelope('r1', { body: { user: { name: 'Ada' } } });

    expect(matchesStreamFilters(filters, envelope, () => undefined)).toBe(true);
  });

  /*
  Scenario: Matching an escaped literal body key in a form body
  Given a body field filter whose key escapes a literal dot
  When the request body is URL-encoded form data with that literal key
  Then the envelope matches
  */
  it('should match escaped body field keys in form bodies', () => {
    const filters: INormalizedStreamFilters = {
      types: ['request'],
      bodyFields: { 'a\\.b': ['1'] },
    };
    const envelope = requestEnvelope('r1', { body: 'a.b=1' });

    expect(matchesStreamFilters(filters, envelope, () => undefined)).toBe(true);
  });

  /*
  Scenario: Matching a flat body key through the literal field fallback
  Given a dotted body field filter and a flat body object with that literal key
  When matchesStreamFilters evaluates the request
  Then the envelope matches via the literal key fallback
  */
  it('should match flat body keys through the literal field fallback', () => {
    const filters: INormalizedStreamFilters = {
      types: ['request'],
      bodyFields: { 'a.b': ['1'] },
    };
    const envelope = requestEnvelope('r1', { body: { 'a.b': '1' } });

    expect(matchesStreamFilters(filters, envelope, () => undefined)).toBe(true);
  });

  /*
  Scenario: Matching response protocol through correlated request context
  Given a protocol filter on protocol-less response envelopes
  When matchesStreamFilters looks up the request context
  Then the protocol is enforced from the context
  */
  it('should match response protocol from request context', () => {
    const filters: INormalizedStreamFilters = {
      types: ['response'],
      protocols: ['http'],
    };

    expect(
      matchesStreamFilters(filters, responseEnvelope('r1'), () => ({ protocol: 'http' }))
    ).toBe(true);
    expect(matchesStreamFilters(filters, responseEnvelope('r2'), () => ({ protocol: 'ws' }))).toBe(
      false
    );
  });

  /*
  Scenario: Enforcing response status code filters
  Given a response code filter
  When response envelopes with different statuses arrive
  Then only the selected status code matches
  */
  it('should filter response envelopes by status code', () => {
    const filters: INormalizedStreamFilters = {
      types: ['response'],
      responseCodes: [201],
    };

    expect(matchesStreamFilters(filters, responseEnvelope('r1', 201), () => undefined)).toBe(true);
    expect(matchesStreamFilters(filters, responseEnvelope('r2', 500), () => undefined)).toBe(false);
  });

  /*
  Scenario: Matching canonical type action patterns
  Given a wildcard action type filter
  When a request envelope with an action arrives
  Then the canonical request.accepted name matches
  */
  it('should match canonical type action patterns', () => {
    const filters: INormalizedStreamFilters = { types: ['request.*'] };
    const envelope = requestEnvelope('r1', { method: 'GET' });

    expect(matchesStreamFilters(filters, envelope, () => undefined)).toBe(true);
  });

  /*
  Scenario: Keeping request-only filters permissive without context
  Given a response envelope with no stored request context
  When request filters are evaluated
  Then the envelope is not excluded by the missing context
  */
  it('should not exclude request-filtered envelopes when context is absent', () => {
    const filters: INormalizedStreamFilters = { types: ['response'], methods: ['POST'] };

    expect(matchesStreamFilters(filters, responseEnvelope('r1'), () => undefined)).toBe(true);
  });

  /*
  Scenario: Matching event names against glob filters
  Given an event name glob filter
  When event envelopes with matching and non-matching names arrive
  Then only the matching event passes
  */
  it('should match event envelopes by glob name', () => {
    const filters: INormalizedStreamFilters = { types: ['event'], events: ['user.*'] };
    const matching: IManageEnvelope = {
      type: 'event',
      event: { name: 'user.created' },
    };
    const other: IManageEnvelope = {
      type: 'event',
      event: { name: 'order.created' },
    };

    expect(matchesStreamFilters(filters, matching, () => undefined)).toBe(true);
    expect(matchesStreamFilters(filters, other, () => undefined)).toBe(false);
  });

  /*
  Scenario: Extracting a request id
  Given a request envelope
  When extractEnvelopeRequestId is called
  Then the request id is returned
  */
  it('should extract request id', () => {
    const envelope = requestEnvelope('r1', { method: 'POST' });

    expect(extractEnvelopeRequestId(envelope)).toBe('r1');
  });

  /*
  Scenario: Extracting request context
  Given a request envelope
  When extractEnvelopeOwnRequestContext is called
  Then the request context fields are returned
  */
  it('should extract request context', () => {
    const envelope = requestEnvelope('r1', {
      method: 'POST',
      path: '/users',
      resolvedPath: '/users/42',
      protocol: 'http',
      query: 'page=1',
      body: '{"name":"a"}',
      rawBody: '{"name":"a"}',
    });

    expect(extractEnvelopeOwnRequestContext(envelope)).toEqual({
      method: 'POST',
      path: '/users',
      resolvedPath: '/users/42',
      protocol: 'http',
      query: 'page=1',
      body: '{"name":"a"}',
      rawBody: '{"name":"a"}',
    });
  });
});
