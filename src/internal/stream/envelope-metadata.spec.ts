import { describe, expect, it, vi } from 'vitest';
import { STREAM_HOST_TYPES, STREAM_SELECTOR_TYPES } from '../../constants';
import type { IManageEnvelope } from '../../types';
import {
  expandQueryTypePattern,
  extractEnvelopeAction,
  extractEnvelopeChannel,
  extractEnvelopeOwnRequestContext,
  extractEnvelopeRequestId,
  malformedEnvelopeReason,
  REQUEST_ACCEPTED_TYPE,
  REQUEST_CAPTURE_TYPE,
  REQUEST_CONTEXT_CAPTURE_TARGETS,
  resolveCanonicalEnvelopeType,
  resolveEnvelopeProtocol,
  resolveEnvelopeRequestContext,
  STREAM_ENVELOPE_TYPES,
  supportsEnvelopeRequestFilters,
} from './envelope-metadata';

const subscribedEnvelope: IManageEnvelope = { type: 'subscribed' };
const eventEnvelope: IManageEnvelope = {
  type: 'event',
  event: { name: 'user.created' },
};
const pushEnvelope: IManageEnvelope = {
  type: 'push',
  push: { channel: 'orders/eu' },
};
const consumerEnvelope: IManageEnvelope = {
  type: 'consumer',
  consumer: { action: 'connected', channel: 'orders/eu', protocol: 'ws' },
};
const scheduleEnvelope: IManageEnvelope = {
  type: 'schedule',
  schedule: { action: 'started', channel: 'orders/eu' },
};
const requestEnvelope: IManageEnvelope = {
  type: 'request',
  request: {
    action: 'accepted',
    requestId: 'req-1',
    method: 'POST',
    path: '/orders',
    resolvedPath: '/orders/42',
    protocol: 'http',
    query: 'page=2',
    body: { name: 'Ada' },
    rawBody: '{"name":"Ada"}',
  },
};
const expectedRequestContext = {
  method: 'POST',
  path: '/orders',
  resolvedPath: '/orders/42',
  protocol: 'http',
  query: 'page=2',
  body: { name: 'Ada' },
  rawBody: '{"name":"Ada"}',
};
const responseEnvelope: IManageEnvelope = {
  type: 'response',
  response: { action: 'sent', requestId: 'req-2', statusCode: 201 },
};
const exampleEnvelope: IManageEnvelope = {
  type: 'example',
  example: {
    action: 'picked',
    requestId: 'req-3',
    channel: 'orders/eu',
    protocol: 'signalr',
  },
};
const unknownEnvelope = { type: 'unknown' } as unknown as IManageEnvelope;

const allEnvelopes: Array<[string, IManageEnvelope]> = [
  ['subscribed', subscribedEnvelope],
  ['event', eventEnvelope],
  ['push', pushEnvelope],
  ['consumer', consumerEnvelope],
  ['schedule', scheduleEnvelope],
  ['request', requestEnvelope],
  ['response', responseEnvelope],
  ['example', exampleEnvelope],
];

describe('stream envelope metadata', () => {
  /*
  Scenario: Exposing stream host type metadata
  Given the stream envelope metadata module
  When the exported host types are read
  Then the selector-capable domain types are listed
  */
  it('should expose the stream host types', () => {
    expect(STREAM_HOST_TYPES).toEqual([
      'push',
      'consumer',
      'schedule',
      'request',
      'response',
      'example',
    ]);
  });

  /*
  Scenario: Exposing stream selector type metadata
  Given the stream envelope metadata module
  When the exported selector types are read
  Then host types plus the subscribed control type are listed
  */
  it('should expose the stream selector types', () => {
    expect(STREAM_SELECTOR_TYPES).toEqual([...STREAM_HOST_TYPES, 'subscribed']);
  });

  /*
  Scenario: Exposing all runtime envelope types
  Given the stream envelope metadata module
  When the exported envelope types are read
  Then domain, event, and subscribed control types are listed
  */
  it('should expose all runtime envelope types', () => {
    expect(STREAM_ENVELOPE_TYPES).toEqual([
      'subscribed',
      'event',
      'push',
      'consumer',
      'schedule',
      'request',
      'response',
      'example',
    ]);
  });

  /*
  Scenario: Extracting action per envelope type
  Given one envelope of every supported type
  When extractEnvelopeAction reads each envelope
  Then only action-bearing envelopes return their action
  */
  it.each<[string, IManageEnvelope, string | undefined]>([
    ['subscribed', subscribedEnvelope, undefined],
    ['event', eventEnvelope, undefined],
    ['push', pushEnvelope, undefined],
    ['consumer', consumerEnvelope, 'connected'],
    ['schedule', scheduleEnvelope, 'started'],
    ['request', requestEnvelope, 'accepted'],
    ['response', responseEnvelope, 'sent'],
    ['example', exampleEnvelope, 'picked'],
  ])('should extract action for %s envelopes', (_name, envelope, expected) => {
    expect(extractEnvelopeAction(envelope)).toBe(expected);
  });

  /*
  Scenario: Resolving canonical type per envelope type
  Given one envelope of every supported type plus an actionless request
  When resolveCanonicalEnvelopeType reads each envelope
  Then action-bearing envelopes become type.action and others stay type
  */
  it.each<[string, IManageEnvelope, string]>([
    ['subscribed', subscribedEnvelope, 'subscribed'],
    ['event', eventEnvelope, 'event'],
    ['push', pushEnvelope, 'push'],
    ['consumer', consumerEnvelope, 'consumer.connected'],
    ['schedule', scheduleEnvelope, 'schedule.started'],
    ['request', requestEnvelope, 'request.accepted'],
    ['response', responseEnvelope, 'response.sent'],
    ['example', exampleEnvelope, 'example.picked'],
    ['actionless request', { type: 'request', request: {} }, 'request'],
  ])('should resolve canonical type for %s envelopes', (_name, envelope, expected) => {
    expect(resolveCanonicalEnvelopeType(envelope)).toBe(expected);
  });

  /*
  Scenario: Extracting channel per envelope type
  Given one envelope of every supported type
  When extractEnvelopeChannel reads each envelope
  Then only channel-bearing envelopes return their channel
  */
  it.each<[string, IManageEnvelope, string | undefined]>([
    ['subscribed', subscribedEnvelope, undefined],
    ['event', eventEnvelope, undefined],
    ['push', pushEnvelope, 'orders/eu'],
    ['consumer', consumerEnvelope, 'orders/eu'],
    ['schedule', scheduleEnvelope, 'orders/eu'],
    ['request', requestEnvelope, undefined],
    ['response', responseEnvelope, undefined],
    ['example', exampleEnvelope, 'orders/eu'],
  ])('should extract channel for %s envelopes', (_name, envelope, expected) => {
    expect(extractEnvelopeChannel(envelope)).toBe(expected);
  });

  /*
  Scenario: Resolving protocol per envelope type and context fallback
  Given envelopes with own protocols, context fallbacks, and protocol-less types
  When resolveEnvelopeProtocol reads each envelope with its context
  Then own protocols win, response/example fall back to context, and others stay undefined
  */
  it.each<[string, IManageEnvelope, { protocol?: string } | undefined, string | undefined]>([
    ['request', requestEnvelope, { protocol: 'ws' }, 'http'],
    ['consumer', consumerEnvelope, undefined, 'ws'],
    ['example with own protocol', exampleEnvelope, { protocol: 'http' }, 'signalr'],
    [
      'example falling back to context',
      { type: 'example', example: { action: 'picked', requestId: 'req-3' } },
      { protocol: 'ws' },
      'ws',
    ],
    ['response from context', responseEnvelope, { protocol: 'http' }, 'http'],
    ['response without context', responseEnvelope, undefined, undefined],
    ['event without protocol', eventEnvelope, { protocol: 'http' }, undefined],
    ['push without protocol', pushEnvelope, { protocol: 'http' }, undefined],
    ['schedule without protocol', scheduleEnvelope, { protocol: 'http' }, undefined],
    ['subscribed without protocol', subscribedEnvelope, { protocol: 'http' }, undefined],
  ])('should resolve protocol for %s envelopes', (_name, envelope, context, expected) => {
    expect(resolveEnvelopeProtocol(envelope, context)).toBe(expected);
  });

  /*
  Scenario: Extracting request id per envelope type
  Given one envelope of every supported type
  When extractEnvelopeRequestId reads each envelope
  Then request, response, and example envelopes return their request id
  */
  it.each<[string, IManageEnvelope, string | undefined]>([
    ['subscribed', subscribedEnvelope, undefined],
    ['event', eventEnvelope, undefined],
    ['push', pushEnvelope, undefined],
    ['consumer', consumerEnvelope, undefined],
    ['schedule', scheduleEnvelope, undefined],
    ['request', requestEnvelope, 'req-1'],
    ['response', responseEnvelope, 'req-2'],
    ['example', exampleEnvelope, 'req-3'],
  ])('should extract request id for %s envelopes', (_name, envelope, expected) => {
    expect(extractEnvelopeRequestId(envelope)).toBe(expected);
  });

  /*
  Scenario: Extracting own request context per envelope type
  Given one envelope of every supported type
  When extractEnvelopeOwnRequestContext reads each envelope
  Then only request envelopes return their own request context
  */
  it.each<[string, IManageEnvelope, typeof expectedRequestContext | undefined]>([
    ...allEnvelopes.map(
      ([name, envelope]): [string, IManageEnvelope, typeof expectedRequestContext | undefined] => [
        name,
        envelope,
        name === 'request' ? expectedRequestContext : undefined,
      ]
    ),
  ])('should extract own request context for %s envelopes', (_name, envelope, expected) => {
    expect(extractEnvelopeOwnRequestContext(envelope)).toEqual(expected);
  });

  /*
  Scenario: Resolving request context from a request envelope
  Given a request envelope and a lookup that returns a different context
  When resolveEnvelopeRequestContext resolves the context
  Then the request envelope's own context is returned without lookup
  */
  it('should resolve own request context for request envelopes', () => {
    const lookup = vi.fn(() => ({ method: 'GET' }));

    const context = resolveEnvelopeRequestContext(requestEnvelope, lookup);

    expect(context).toEqual(expectedRequestContext);
    expect(lookup).not.toHaveBeenCalled();
  });

  /*
  Scenario: Resolving looked-up and missing request context per envelope type
  Given response, example, and non-request envelopes with lookup functions
  When resolveEnvelopeRequestContext resolves the context
  Then response and example use lookup by request id and others return undefined
  */
  it.each<
    [
      string,
      IManageEnvelope,
      (requestId: string | undefined) => { method?: string } | undefined,
      { method?: string } | undefined,
    ]
  >([
    [
      'response lookup',
      responseEnvelope,
      (requestId) => (requestId === 'req-2' ? { method: 'GET' } : undefined),
      { method: 'GET' },
    ],
    [
      'example lookup',
      exampleEnvelope,
      (requestId) => (requestId === 'req-3' ? { method: 'POST' } : undefined),
      { method: 'POST' },
    ],
    ['response missing context', responseEnvelope, () => undefined, undefined],
    ['example missing context', exampleEnvelope, () => undefined, undefined],
    ['event without context', eventEnvelope, () => ({ method: 'GET' }), undefined],
    ['push without context', pushEnvelope, () => ({ method: 'GET' }), undefined],
    ['schedule without context', scheduleEnvelope, () => ({ method: 'GET' }), undefined],
    ['subscribed without context', subscribedEnvelope, () => ({ method: 'GET' }), undefined],
  ])('should resolve request context for %s', (_name, envelope, lookup, expected) => {
    expect(resolveEnvelopeRequestContext(envelope, lookup)).toEqual(expected);
  });

  /*
  Scenario: Reporting request filter support per envelope type
  Given one envelope of every supported type
  When supportsEnvelopeRequestFilters reads each envelope
  Then request, response, and example envelopes support request filters
  */
  it.each<[string, IManageEnvelope, boolean]>([
    ['subscribed', subscribedEnvelope, false],
    ['event', eventEnvelope, false],
    ['push', pushEnvelope, false],
    ['consumer', consumerEnvelope, false],
    ['schedule', scheduleEnvelope, false],
    ['request', requestEnvelope, true],
    ['response', responseEnvelope, true],
    ['example', exampleEnvelope, true],
  ])('should report request filter support for %s envelopes', (_name, envelope, expected) => {
    expect(supportsEnvelopeRequestFilters(envelope)).toBe(expected);
  });

  /*
  Scenario: Expanding query type patterns
  Given bare, already-expanded, and unknown type patterns
  When expandQueryTypePattern expands each pattern
  Then action-bearing bare types expand to type.* and others remain unchanged
  */
  it.each<[string, string]>([
    ['consumer', 'consumer.*'],
    ['schedule', 'schedule.*'],
    ['request', 'request.*'],
    ['response', 'response.*'],
    ['example', 'example.*'],
    ['push', 'push'],
    ['event', 'event'],
    ['subscribed', 'subscribed'],
    ['request.*', 'request.*'],
    ['*', '*'],
    ['unknown', 'unknown'],
  ])('should expand query type pattern %s', (pattern, expected) => {
    expect(expandQueryTypePattern(pattern)).toBe(expected);
  });

  /*
  Scenario: Exposing the request accepted type constant
  Given the stream envelope metadata module
  When REQUEST_ACCEPTED_TYPE is read
  Then it equals the canonical accepted request type
  */
  it('should expose the request accepted type', () => {
    expect(REQUEST_ACCEPTED_TYPE).toBe('request.accepted');
  });

  /*
  Scenario: Exposing the request capture type constant
  Given the stream envelope metadata module
  When REQUEST_CAPTURE_TYPE is read
  Then it equals the expanded request type pattern
  */
  it('should expose the request capture type pattern', () => {
    expect(REQUEST_CAPTURE_TYPE).toBe('request.*');
  });

  /*
  Scenario: Exposing request context capture targets
  Given the stream envelope metadata module
  When REQUEST_CONTEXT_CAPTURE_TARGETS is read
  Then response and example capture actions are listed
  */
  it('should expose request context capture targets', () => {
    expect(REQUEST_CONTEXT_CAPTURE_TARGETS).toEqual([
      { type: 'response', action: 'sent' },
      { type: 'example', action: 'picked' },
    ]);
  });

  /*
  Scenario: Falling back gracefully when extracting an unknown envelope action
  Given an envelope whose type is not part of the metadata table
  When extractEnvelopeAction reads it
  Then undefined is returned without throwing
  */
  it('should return undefined action for unknown envelopes', () => {
    expect(extractEnvelopeAction(unknownEnvelope)).toBeUndefined();
  });

  /*
  Scenario: Falling back gracefully when resolving an unknown canonical type
  Given an envelope whose type is not part of the metadata table
  When resolveCanonicalEnvelopeType reads it
  Then the raw type is returned without throwing
  */
  it('should return the raw type for unknown envelopes', () => {
    expect(resolveCanonicalEnvelopeType(unknownEnvelope)).toBe('unknown');
  });

  /*
  Scenario: Falling back gracefully when extracting an unknown envelope channel
  Given an envelope whose type is not part of the metadata table
  When extractEnvelopeChannel reads it
  Then undefined is returned without throwing
  */
  it('should return undefined channel for unknown envelopes', () => {
    expect(extractEnvelopeChannel(unknownEnvelope)).toBeUndefined();
  });

  /*
  Scenario: Falling back gracefully when resolving an unknown envelope protocol
  Given an envelope whose type is not part of the metadata table
  When resolveEnvelopeProtocol reads it with a context
  Then undefined is returned without throwing
  */
  it('should return undefined protocol for unknown envelopes', () => {
    expect(resolveEnvelopeProtocol(unknownEnvelope, { protocol: 'http' })).toBeUndefined();
  });

  /*
  Scenario: Falling back gracefully when extracting an unknown request id
  Given an envelope whose type is not part of the metadata table
  When extractEnvelopeRequestId reads it
  Then undefined is returned without throwing
  */
  it('should return undefined request id for unknown envelopes', () => {
    expect(extractEnvelopeRequestId(unknownEnvelope)).toBeUndefined();
  });

  /*
  Scenario: Falling back gracefully when extracting unknown own request context
  Given an envelope whose type is not part of the metadata table
  When extractEnvelopeOwnRequestContext reads it
  Then undefined is returned without throwing
  */
  it('should return undefined own request context for unknown envelopes', () => {
    expect(extractEnvelopeOwnRequestContext(unknownEnvelope)).toBeUndefined();
  });

  /*
  Scenario: Falling back gracefully when checking unknown request filter support
  Given an envelope whose type is not part of the metadata table
  When supportsEnvelopeRequestFilters reads it
  Then false is returned without throwing
  */
  it('should report no request filter support for unknown envelopes', () => {
    expect(supportsEnvelopeRequestFilters(unknownEnvelope)).toBe(false);
  });

  /*
  Scenario: Falling back gracefully when resolving unknown request context
  Given an envelope whose type is not part of the metadata table
  When resolveEnvelopeRequestContext reads it with a lookup
  Then undefined is returned without throwing
  */
  it('should return undefined request context for unknown envelopes', () => {
    expect(
      resolveEnvelopeRequestContext(unknownEnvelope, () => ({ method: 'GET' }))
    ).toBeUndefined();
  });

  /*
  Scenario: Rejecting malformed envelope shapes with descriptive reasons
  Given non-object values, missing or unknown types, and missing payload objects
  When malformedEnvelopeReason validates each value
  Then it reports the exact structural reason
  */
  it.each<[string, unknown, string]>([
    ['null', null, 'expected a JSON object'],
    ['array', [], 'expected a JSON object'],
    ['missing type', {}, 'expected a string type'],
    ['non-string type', { type: 1 }, 'expected a string type'],
    ['unknown type', { type: 'unknown' }, 'unknown envelope type: unknown'],
    ['missing event payload', { type: 'event' }, 'expected event to be an object'],
    ['non-object push payload', { type: 'push', push: 'x' }, 'expected push to be an object'],
    ['missing response payload', { type: 'response' }, 'expected response to be an object'],
  ])('should report malformed %s envelopes', (_name, value, expected) => {
    expect(malformedEnvelopeReason(value)).toBe(expected);
  });

  /*
  Scenario: Accepting valid envelope payload shapes
  Given subscribed and payload-bearing envelopes with object payloads
  When malformedEnvelopeReason validates each value
  Then no malformed reason is returned
  */
  it.each<[string, unknown]>([
    ['subscribed control frame', { type: 'subscribed', ts: 1 }],
    ['event envelope', { type: 'event', event: { name: 'user.created' } }],
    ['push envelope', { type: 'push', push: { channel: 'c' } }],
    ['consumer envelope', { type: 'consumer', consumer: {} }],
    ['schedule envelope', { type: 'schedule', schedule: {} }],
    ['request envelope', { type: 'request', request: {} }],
    ['response envelope', { type: 'response', response: {} }],
    ['example envelope', { type: 'example', example: {} }],
  ])('should accept %s envelopes', (_name, value) => {
    expect(malformedEnvelopeReason(value)).toBeUndefined();
  });
});
