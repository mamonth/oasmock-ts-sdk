/*
Scenario: Validating low-level async example request inputs at runtime
Given raw parameters passed to normalizeAsyncExampleRequest
When parameters or conditions are not non-null objects
Then the function rejects with OASMockValidationError instead of a raw TypeError
*/

import { describe, expect, it } from 'vitest';
import { OASMockValidationError } from '../errors';
import type { IAsyncExampleRequest } from '../types';
import { normalizeAsyncExampleRequest, resolveDropKind } from './async-request';

describe('normalizeAsyncExampleRequest', () => {
  /*
  Scenario: Rejecting non-object async example requests
  Given null, undefined, string, number, or array parameters
  When normalizeAsyncExampleRequest is called
  Then throws OASMockValidationError instead of a raw TypeError
  */
  it.each([
    ['null', null],
    ['undefined', undefined],
    ['string', 'request'],
    ['number', 1],
    ['array', []],
  ])('should reject %s params', (_name, params) => {
    expect(() => normalizeAsyncExampleRequest(params as unknown as IAsyncExampleRequest)).toThrow(
      OASMockValidationError
    );
  });

  /*
  Scenario: Rejecting null or non-object async conditions
  Given an async request whose conditions are null, primitive, or array
  When normalizeAsyncExampleRequest is called
  Then throws OASMockValidationError instead of a raw TypeError
  */
  it.each([
    ['null', null],
    ['string', 'conditions'],
    ['number', 1],
    ['array', []],
  ])('should reject %s conditions', (_name, conditions) => {
    expect(() =>
      normalizeAsyncExampleRequest({
        channel: '/schema/user/updates',
        conditions: conditions as unknown as Record<string, unknown>,
        payload: {},
      })
    ).toThrow(OASMockValidationError);
  });

  /*
  Scenario: Preserving valid async request normalization
  Given a valid request with empty conditions and no protocol
  When normalizeAsyncExampleRequest is called
  Then conditions are omitted and protocol defaults to ws
  */
  it('should omit empty conditions and default protocol', () => {
    expect(
      normalizeAsyncExampleRequest({ channel: '/schema/user/updates', conditions: {}, payload: {} })
    ).toEqual({
      channel: '/schema/user/updates',
      protocol: 'ws',
      payload: {},
    });
  });
});

describe('normalizeAsyncExampleRequest validation', () => {
  /*
  Scenario: Rejecting empty or non-string async channels
  Given a channel that is empty, whitespace, null, or a number
  When normalizeAsyncExampleRequest is called
  Then it throws OASMockValidationError instead of a raw TypeError
  */
  it.each<[string, unknown]>([
    ['empty string', ''],
    ['whitespace', '   '],
    ['null', null],
    ['number', 42],
    ['array', []],
  ])('should reject %s channel', (_name, channel) => {
    expect(() =>
      normalizeAsyncExampleRequest({
        channel: channel as string,
        payload: {},
      })
    ).toThrow(OASMockValidationError);
  });

  /*
  Scenario: Rejecting invalid async protocols
  Given a protocol outside the http/ws/signalr enum or a non-string
  When normalizeAsyncExampleRequest is called
  Then it throws OASMockValidationError
  */
  it.each<[string, unknown]>([
    ['ftp', 'ftp'],
    ['empty', ''],
    ['null', null],
    ['number', 1],
  ])('should reject %s protocol', (_name, protocol) => {
    expect(() =>
      normalizeAsyncExampleRequest({
        channel: '/ch',
        protocol: protocol as IAsyncExampleRequest['protocol'],
        payload: {},
      })
    ).toThrow(OASMockValidationError);
  });

  /*
  Scenario: Rejecting out-of-range async response codes
  Given a response code below 100, above 599, fractional, or a string
  When normalizeAsyncExampleRequest is called
  Then it throws OASMockValidationError
  */
  it.each<[string, unknown]>([
    ['below range', 99],
    ['above range', 600],
    ['fractional', 200.5],
    ['string', '200'],
  ])('should reject %s response code', (_name, code) => {
    expect(() =>
      normalizeAsyncExampleRequest({
        channel: '/ch',
        code: code as number,
        payload: {},
      })
    ).toThrow(OASMockValidationError);
  });

  /*
  Scenario: Rejecting non-boolean async once and validate flags
  Given once or validate values that are strings, numbers, or null
  When normalizeAsyncExampleRequest is called
  Then it throws OASMockValidationError
  */
  it.each<[string, 'once' | 'validate', unknown]>([
    ['string once', 'once', 'yes'],
    ['number once', 'once', 1],
    ['null once', 'once', null],
    ['string validate', 'validate', 'no'],
    ['number validate', 'validate', 0],
    ['null validate', 'validate', null],
  ])('should reject %s', (_name, field, value) => {
    expect(() =>
      normalizeAsyncExampleRequest({
        channel: '/ch',
        [field]: value,
        payload: {},
      } as unknown as IAsyncExampleRequest)
    ).toThrow(OASMockValidationError);
  });

  /*
  Scenario: Rejecting malformed async response headers
  Given headers that are null, an array, a string, or contain non-string values
  When normalizeAsyncExampleRequest is called
  Then it throws OASMockValidationError
  */
  it.each<[string, unknown]>([
    ['null', null],
    ['array', []],
    ['string', 'x'],
    ['number value', { 'x-a': 1 }],
    ['mixed array value', { 'x-a': ['ok', 2] }],
  ])('should reject %s headers', (_name, headers) => {
    expect(() =>
      normalizeAsyncExampleRequest({
        channel: '/ch',
        headers: headers as IAsyncExampleRequest['headers'],
        payload: {},
      })
    ).toThrow(OASMockValidationError);
  });

  /*
  Scenario: Rejecting unsupported async condition value shapes
  Given a condition value that is an array, null, non-finite number, function, or undefined
  When normalizeAsyncExampleRequest is called
  Then it throws OASMockValidationError
  */
  it.each<[string, unknown]>([
    ['array', ['a']],
    ['null', null],
    ['NaN', Number.NaN],
    ['function', () => {}],
    ['undefined', undefined],
  ])('should reject %s condition value', (_name, value) => {
    expect(() =>
      normalizeAsyncExampleRequest({
        channel: '/ch',
        conditions: { '{$request.body.id}': value },
        payload: {},
      })
    ).toThrow(OASMockValidationError);
  });
});

describe('resolveDropKind', () => {
  /*
  Scenario: Accepting valid drop kinds
  Given the supported reset and close drop kinds
  When resolveDropKind is called
  Then the drop kind is returned
  */
  it.each(['reset', 'close'] as const)('should accept drop kind %s', (drop) => {
    expect(resolveDropKind(drop)).toBe(drop);
  });

  /*
  Scenario: Rejecting invalid drop kinds
  Given unsupported, empty, null, or non-string drop values
  When resolveDropKind is called
  Then OASMockValidationError is thrown
  */
  it.each<[string, unknown]>([
    ['unsupported string', 'invalid'],
    ['empty string', ''],
    ['null', null],
    ['number', 1],
  ])('should reject %s drop kind', (_name, drop) => {
    expect(() => resolveDropKind(drop as Parameters<typeof resolveDropKind>[0])).toThrow(
      OASMockValidationError
    );
  });
});

describe('normalizeAsyncExampleRequest normalization', () => {
  /*
  Scenario: Normalizing an event-driven async example
  Given an event example with delay and ttl duration strings
  When normalizeAsyncExampleRequest is called
  Then delay becomes milliseconds, ttl becomes seconds, and event conditions remain
  */
  it('should normalize event example durations and conditions', () => {
    expect(
      normalizeAsyncExampleRequest({
        channel: '/ch',
        protocol: 'ws',
        conditions: { '{$event.name}': 'user.created' },
        delay: '1s',
        ttl: '10s',
        validate: false,
        payload: { ok: true },
      })
    ).toEqual({
      channel: '/ch',
      protocol: 'ws',
      conditions: { '{$event.name}': 'user.created' },
      delay: 1000,
      ttl: 10,
      validate: false,
      payload: { ok: true },
    });
  });

  /*
  Scenario: Normalizing an async reply example
  Given a reply request with durations, drop, headers arrays, code, and payload
  When normalizeAsyncExampleRequest is called
  Then all resolved fields and comma-joined headers are returned
  */
  it('should normalize reply durations, drop, response code, and headers', () => {
    expect(
      normalizeAsyncExampleRequest({
        channel: '/schema/user/updates',
        protocol: 'http',
        conditions: { '{$request.body.id}': '1' },
        delay: '250ms',
        ttl: '1m',
        drop: 'reset',
        code: 201,
        headers: { 'x-first': ['a', 'b'], 'x-second': 'value' },
        payload: { ok: true },
      })
    ).toEqual({
      channel: '/schema/user/updates',
      protocol: 'http',
      conditions: { '{$request.body.id}': '1' },
      delay: 250,
      ttl: 60,
      drop: 'reset',
      code: 201,
      headers: { 'x-first': 'a, b', 'x-second': 'value' },
      payload: { ok: true },
    });
  });

  /*
  Scenario: Normalizing an interval async example
  Given an interval request with default protocol omitted and a payload
  When normalizeAsyncExampleRequest is called
  Then the interval and default ws protocol are returned
  */
  it('should normalize interval examples', () => {
    expect(
      normalizeAsyncExampleRequest({
        channel: '/ch',
        interval: 1000,
        payload: { ping: 'pong' },
      })
    ).toEqual({
      channel: '/ch',
      protocol: 'ws',
      interval: 1000,
      payload: { ping: 'pong' },
    });
  });

  /*
  Scenario: Rejecting drop on emission and event-context examples
  Given interval or event-context requests that specify a drop kind
  When normalizeAsyncExampleRequest is called
  Then drop is rejected as unsupported for emission examples
  */
  it.each<[string, Record<string, unknown>]>([
    ['interval', { interval: 1000 }],
    ['event-context', { conditions: { '{$event.name}': 'user.created' } }],
  ])('should reject drop on %s examples', (_name, trigger) => {
    expect(() =>
      normalizeAsyncExampleRequest({
        channel: '/ch',
        ...trigger,
        drop: 'reset',
        payload: {},
      } as IAsyncExampleRequest)
    ).toThrow('drop is valid only for reply/response examples');
  });
});
