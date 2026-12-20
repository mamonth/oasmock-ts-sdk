/*
Scenario: Mapping between SDK types and generated API types
Given validated conditions, responses, and normalized async parameters
When mapping functions run
Then they produce the expected generated API request structures
*/

import { describe, expect, it } from 'vitest';
import { OASMockValidationError } from '../errors';
import { captureError } from '../test-support/errors';
import type { IAsyncExampleRequest, IResponseData } from '../types';
import {
  mapAsyncExampleToRequest,
  mapConditionsToAddExampleRequest,
  mapResponseDataToExampleResponse,
} from './mappers';

describe('mapResponseDataToExampleResponse', () => {
  /*
  Scenario: Mapping validated response fields
  Given response data with code, headers, and body
  When mapResponseDataToExampleResponse is called
  Then header values are normalized and the mapped response is returned
  */
  it('should map response fields with normalized headers', () => {
    const responseData: IResponseData = {
      code: 201,
      headers: { 'content-type': ['application/json', 'charset=utf-8'] },
      body: { id: 123 },
    };

    const result = mapResponseDataToExampleResponse(responseData);

    expect(result).toEqual({
      code: 201,
      headers: { 'content-type': 'application/json, charset=utf-8' },
      body: { id: 123 },
    });
  });

  /*
  Scenario: Defaulting code to 200 when omitted
  Given response data with an array body and no code
  When mapResponseDataToExampleResponse is called
  Then the default code 200 and body are returned without headers
  */
  it('should default code to 200 when omitted', () => {
    const responseData: IResponseData = { body: [1, 2, 3] };

    const result = mapResponseDataToExampleResponse(responseData);

    expect(result).toEqual({ code: 200, body: [1, 2, 3] });
    expect(result.headers).toBeUndefined();
  });

  /*
  Scenario: Propagating response data validation failures
  Given response data rejected by validation
  When mapResponseDataToExampleResponse is called
  Then the validation error propagates
  */
  it('should propagate validation failures', () => {
    const failure = captureError(() => mapResponseDataToExampleResponse({ code: 200.5 }));

    expect(failure).toBeInstanceOf(OASMockValidationError);
    expect((failure as Error).message).toBe('Invalid response code: 200.5. Must be an integer');
  });
});

describe('mapConditionsToAddExampleRequest', () => {
  /*
  Scenario: Mapping conditions with path and method only
  Given validated conditions with only path and method
  When mapConditionsToAddExampleRequest is called
  Then the request omits extra conditions and optional lifetime fields
  */
  it('should map basic conditions without extra conditions', () => {
    const conditions = { path: '/test', method: 'POST' as const };
    const responseData = { code: 200 };

    const result = mapConditionsToAddExampleRequest(conditions, responseData);

    expect(result).toEqual({
      path: '/test',
      method: 'POST',
      response: { code: 200 },
    });
    expect(result.conditions).toBeUndefined();
    expect(result).not.toHaveProperty('ttl');
    expect(result).not.toHaveProperty('delay');
    expect(result).not.toHaveProperty('drop');
  });

  /*
  Scenario: Mapping conditions with extra conditions
  Given validated conditions with extra runtime-expression keys
  When mapConditionsToAddExampleRequest is called
  Then extra keys are moved into the conditions object and method stays undefined
  */
  it('should include extra conditions in the conditions object', () => {
    const conditions = {
      path: '/test',
      '{$request.query.id}': '123',
      '{$request.header.auth}': 'Bearer token',
    };
    const responseData = { code: 200 };

    const result = mapConditionsToAddExampleRequest(conditions, responseData);
    if (!('path' in result)) {
      throw new Error('Expected a sync example request');
    }

    expect(result.path).toBe('/test');
    expect(result.method).toBeUndefined();
    expect(result.conditions).toEqual({
      '{$request.query.id}': '123',
      '{$request.header.auth}': 'Bearer token',
    });
  });

  /*
  Scenario: Propagating once and validate flags
  Given response data with a boolean once or validate flag
  When mapConditionsToAddExampleRequest is called
  Then the matching flag is forwarded at the top level
  */
  it.each(['once', 'validate'] as const)('should propagate the %s flag', (flag) => {
    const responseData = { code: 200, [flag]: true };

    const result = mapConditionsToAddExampleRequest({ path: '/test' }, responseData);

    expect(result[flag]).toBe(true);
  });

  /*
  Scenario: Resolving ttl, delay, and drop values
  Given response data with raw ttl, delay, and drop values
  When mapConditionsToAddExampleRequest is called
  Then each raw value is resolved into its wire representation
  */
  it('should resolve ttl, delay, and drop values', () => {
    const responseData = { code: 200, ttl: '1m', delay: '250ms', drop: 'reset' as const };

    const result = mapConditionsToAddExampleRequest({ path: '/test' }, responseData);

    expect(result.ttl).toBe(60);
    expect(result.delay).toBe(250);
    expect(result.drop).toBe('reset');
  });

  /*
  Scenario: Omitting lifetime fields when absent
  Given response data without ttl, delay, or drop
  When mapConditionsToAddExampleRequest is called
  Then those fields are omitted
  */
  it('should omit ttl, delay, and drop when absent', () => {
    const result = mapConditionsToAddExampleRequest({ path: '/test' }, { code: 200 });

    expect(result).not.toHaveProperty('ttl');
    expect(result).not.toHaveProperty('delay');
    expect(result).not.toHaveProperty('drop');
  });

  /*
  Scenario: Propagating ttl resolution failures
  Given response data with a ttl that is not whole seconds
  When mapConditionsToAddExampleRequest is called
  Then the duration validation error propagates
  */
  it('should propagate ttl resolver failures', () => {
    const failure = captureError(() =>
      mapConditionsToAddExampleRequest({ path: '/test' }, { code: 200, ttl: '500ms' })
    );

    expect(failure).toBeInstanceOf(OASMockValidationError);
    expect((failure as Error).message).toBe('ttl must be a whole number of seconds');
  });

  /*
  Scenario: Normalizing response headers in the mapped request
  Given validated response data with headers
  When mapConditionsToAddExampleRequest is called
  Then the response headers are normalized to wire strings
  */
  it('should normalize response headers in the mapped request', () => {
    const result = mapConditionsToAddExampleRequest(
      { path: '/test' },
      { code: 200, headers: { 'x-response': ['a', 'b'] } }
    );

    expect(result.response?.headers).toEqual({ 'x-response': 'a, b' });
  });
});

describe('mapAsyncExampleToRequest', () => {
  /*
  Scenario: Mapping a normalized async reply example
  Given async reply parameters with conditions, headers, delay, drop, and lifetime flags
  When mapAsyncExampleToRequest is called
  Then the validated fields and response are mapped to the wire shape
  */
  it('should map normalized async reply fields', () => {
    const params: IAsyncExampleRequest = {
      channel: '/schema/user/updates',
      protocol: 'http',
      conditions: { '{$request.body.id}': '1' },
      code: 201,
      headers: { 'x-reply': 'yes' },
      drop: 'close',
      delay: '250ms',
      once: true,
      ttl: 10,
      validate: false,
      payload: { ok: true },
    };

    const result = mapAsyncExampleToRequest(params);

    expect(result).toEqual({
      channel: '/schema/user/updates',
      protocol: 'http',
      conditions: { '{$request.body.id}': '1' },
      drop: 'close',
      delay: 250,
      once: true,
      ttl: 10,
      validate: false,
      response: {
        code: 201,
        headers: { 'x-reply': 'yes' },
        body: { ok: true },
      },
    });
  });

  /*
  Scenario: Mapping an interval example with an array payload
  Given an interval example with headers and an array payload
  When mapAsyncExampleToRequest is called
  Then interval and normalized headers are forwarded, conditions are omitted, and the array body passes through
  */
  it('should map interval examples and omit empty conditions', () => {
    const payload = [{ orderId: 'grid-1' }];

    const result = mapAsyncExampleToRequest({
      channel: '/qoden/OpenOrders',
      protocol: 'signalr',
      interval: 1000,
      headers: { 'x-first': ['a', 'b'] },
      payload,
    });

    expect(result.channel).toBe('/qoden/OpenOrders');
    expect(result.protocol).toBe('signalr');
    expect(result.interval).toBe(1000);
    expect(result.conditions).toBeUndefined();
    expect(result.response).toEqual({
      code: 200,
      headers: { 'x-first': 'a, b' },
      body: payload,
    });
  });

  /*
  Scenario: Omitting optional async fields
  Given async parameters with only a channel and payload
  When mapAsyncExampleToRequest is called
  Then the default protocol is applied, optional fields are omitted, and the default response code is used
  */
  it('should omit optional fields and default the response code', () => {
    const result = mapAsyncExampleToRequest({ channel: '/schema/user/updates', payload: {} });

    expect(result).toEqual({
      channel: '/schema/user/updates',
      protocol: 'ws',
      response: { code: 200, body: {} },
    });
    expect(result).not.toHaveProperty('interval');
    expect(result).not.toHaveProperty('delay');
    expect(result).not.toHaveProperty('drop');
    expect(result).not.toHaveProperty('once');
    expect(result).not.toHaveProperty('ttl');
    expect(result).not.toHaveProperty('validate');
  });

  /*
  Scenario: Propagating async normalization failures
  Given async parameters with an empty channel
  When mapAsyncExampleToRequest is called
  Then the normalization validation error propagates
  */
  it('should propagate normalization failures', () => {
    const failure = captureError(() => mapAsyncExampleToRequest({ channel: '   ', payload: {} }));

    expect(failure).toBeInstanceOf(OASMockValidationError);
    expect((failure as Error).message).toBe('Channel must be a non-empty string');
  });

  /*
  Scenario: Omitting the client-side kind discriminator from the wire request
  Given an event example with an explicit kind discriminator
  When mapAsyncExampleToRequest is called
  Then the mapped wire request does not contain kind
  */
  it('should omit kind from the wire request', () => {
    const result = mapAsyncExampleToRequest({
      channel: '/ch',
      kind: 'event',
      conditions: { '{$event.name}': 'user.created' },
      payload: {},
    });

    expect(result).not.toHaveProperty('kind');
    expect(result.conditions).toEqual({ '{$event.name}': 'user.created' });
  });
});
