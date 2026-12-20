/*
Scenario: Mapping between SDK types and generated API types
Given validated conditions, responses, and normalized async parameters
When mapping functions run
Then they produce the expected generated API request structures
*/

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OASMockValidationError } from '../errors';
import type { IAsyncExampleRequest, IResponseData } from '../types';
import {
  mapAsyncExampleToRequest,
  mapConditionsToAddExampleRequest,
  mapResponseDataToExampleResponse,
} from './mappers';

const {
  mockNormalizeAsyncExampleRequest,
  mockResolveDropKind,
  mockResolveDelayMs,
  mockResolveTtlSeconds,
  mockNormalizeHeaders,
  mockValidateRequestConditions,
  mockValidateResponseData,
} = vi.hoisted(() => ({
  mockNormalizeAsyncExampleRequest: vi.fn(),
  mockResolveDropKind: vi.fn(),
  mockResolveDelayMs: vi.fn(),
  mockResolveTtlSeconds: vi.fn(),
  mockNormalizeHeaders: vi.fn(),
  mockValidateRequestConditions: vi.fn(),
  mockValidateResponseData: vi.fn(),
}));

vi.mock('./async-request', () => ({
  normalizeAsyncExampleRequest: mockNormalizeAsyncExampleRequest,
  resolveDropKind: mockResolveDropKind,
}));

vi.mock('./duration', () => ({
  resolveDelayMs: mockResolveDelayMs,
  resolveTtlSeconds: mockResolveTtlSeconds,
}));

vi.mock('./headers', () => ({
  normalizeHeaders: mockNormalizeHeaders,
}));

vi.mock('./validation', () => ({
  validateRequestConditions: mockValidateRequestConditions,
  validateResponseData: mockValidateResponseData,
}));

beforeEach(() => {
  mockValidateRequestConditions.mockReset();
  mockValidateResponseData.mockReset();
  mockNormalizeHeaders.mockReset();
  mockResolveDelayMs.mockReset();
  mockResolveTtlSeconds.mockReset();
  mockResolveDropKind.mockReset();
  mockNormalizeAsyncExampleRequest.mockReset();

  mockValidateRequestConditions.mockImplementation((conditions: unknown) => conditions);
  mockValidateResponseData.mockImplementation((data: unknown) => data);
  mockNormalizeHeaders.mockReturnValue(undefined);
  mockResolveDelayMs.mockImplementation((value: unknown) => value);
  mockResolveTtlSeconds.mockImplementation((value: unknown) => value);
  mockResolveDropKind.mockImplementation((value: unknown) => value);
});

describe('mapResponseDataToExampleResponse', () => {
  /*
  Scenario: Mapping validated response fields
  Given response data with code, headers, and body
  When mapResponseDataToExampleResponse is called
  Then validation and header normalization run and the mapped response is returned
  */
  it('should map response fields through validation and header normalization', () => {
    const rawHeaders = { 'content-type': ['application/json', 'charset=utf-8'] };
    const normalizedHeaders = { 'content-type': 'application/json, charset=utf-8' };
    const responseData: IResponseData = {
      code: 201,
      headers: rawHeaders,
      body: { id: 123 },
    };
    mockNormalizeHeaders.mockReturnValue(normalizedHeaders);

    const result = mapResponseDataToExampleResponse(responseData);

    expect(mockValidateResponseData).toHaveBeenCalledWith(responseData);
    expect(mockNormalizeHeaders).toHaveBeenCalledWith(rawHeaders);
    expect(result).toEqual({
      code: 201,
      headers: normalizedHeaders,
      body: { id: 123 },
    });
    expect(result.headers).toBe(normalizedHeaders);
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
  Then the validation error propagates without normalizing headers
  */
  it('should propagate validation failures', () => {
    const failure = new OASMockValidationError({ message: 'invalid response data' });
    mockValidateResponseData.mockImplementationOnce(() => {
      throw failure;
    });

    expect(() => mapResponseDataToExampleResponse({ code: 200 })).toThrow(failure);
    expect(mockNormalizeHeaders).not.toHaveBeenCalled();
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

    expect(mockValidateRequestConditions).toHaveBeenCalledWith(conditions);
    expect(mockValidateResponseData).toHaveBeenCalledWith(responseData);
    expect(result).toEqual({
      path: '/test',
      method: 'POST',
      response: { code: 200 },
    });
    expect(result.conditions).toBeUndefined();
    expect(mockResolveTtlSeconds).not.toHaveBeenCalled();
    expect(mockResolveDelayMs).not.toHaveBeenCalled();
    expect(mockResolveDropKind).not.toHaveBeenCalled();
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
  Scenario: Resolving ttl, delay, and drop through dependencies
  Given response data with raw ttl, delay, and drop values
  When mapConditionsToAddExampleRequest is called
  Then each raw value is passed to its resolver and the resolved values are mapped
  */
  it('should resolve ttl, delay, and drop values', () => {
    const responseData = { code: 200, ttl: '1m', delay: '250ms', drop: 'reset' as const };
    mockResolveTtlSeconds.mockReturnValue(60);
    mockResolveDelayMs.mockReturnValue(250);
    mockResolveDropKind.mockReturnValue('reset');

    const result = mapConditionsToAddExampleRequest({ path: '/test' }, responseData);

    expect(mockResolveTtlSeconds).toHaveBeenCalledWith('1m');
    expect(mockResolveDelayMs).toHaveBeenCalledWith('250ms');
    expect(mockResolveDropKind).toHaveBeenCalledWith('reset');
    expect(result.ttl).toBe(60);
    expect(result.delay).toBe(250);
    expect(result.drop).toBe('reset');
  });

  /*
  Scenario: Omitting lifetime fields when absent
  Given response data without ttl, delay, or drop
  When mapConditionsToAddExampleRequest is called
  Then those fields are omitted and their resolvers are not called
  */
  it('should omit ttl, delay, and drop when absent', () => {
    const result = mapConditionsToAddExampleRequest({ path: '/test' }, { code: 200 });

    expect(result).not.toHaveProperty('ttl');
    expect(result).not.toHaveProperty('delay');
    expect(result).not.toHaveProperty('drop');
    expect(mockResolveTtlSeconds).not.toHaveBeenCalled();
    expect(mockResolveDelayMs).not.toHaveBeenCalled();
    expect(mockResolveDropKind).not.toHaveBeenCalled();
  });

  /*
  Scenario: Propagating resolver failures
  Given a ttl resolver that rejects the raw duration
  When mapConditionsToAddExampleRequest is called
  Then the resolver error propagates
  */
  it('should propagate ttl resolver failures', () => {
    const failure = new OASMockValidationError({
      message: 'ttl must be a whole number of seconds',
    });
    mockResolveTtlSeconds.mockImplementationOnce(() => {
      throw failure;
    });

    expect(() =>
      mapConditionsToAddExampleRequest({ path: '/test' }, { code: 200, ttl: '500ms' })
    ).toThrow(failure);
  });

  /*
  Scenario: Normalizing response headers in the mapped request
  Given validated response data with headers
  When mapConditionsToAddExampleRequest is called
  Then the response headers come from header normalization
  */
  it('should normalize response headers in the mapped request', () => {
    const normalizedHeaders = { 'x-response': 'a, b' };
    mockNormalizeHeaders.mockReturnValue(normalizedHeaders);

    const result = mapConditionsToAddExampleRequest(
      { path: '/test' },
      { code: 200, headers: { 'x-response': ['a', 'b'] } }
    );

    expect(result.response?.headers).toEqual(normalizedHeaders);
  });
});

describe('mapAsyncExampleToRequest', () => {
  /*
  Scenario: Mapping a normalized async reply example
  Given normalization returns every async request field
  When mapAsyncExampleToRequest is called
  Then the normalized fields and response are mapped to the wire shape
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
    const normalized = {
      channel: '/schema/user/updates',
      protocol: 'http',
      conditions: { '{$request.body.id}': '1' },
      code: 201,
      headers: { 'x-reply': 'yes' },
      drop: 'close',
      delay: 50,
      once: true,
      ttl: 10,
      validate: false,
      payload: { ok: true },
    };
    mockNormalizeAsyncExampleRequest.mockReturnValue(normalized);

    const result = mapAsyncExampleToRequest(params);

    expect(mockNormalizeAsyncExampleRequest).toHaveBeenCalledWith(params);
    expect(result).toEqual({
      channel: '/schema/user/updates',
      protocol: 'http',
      conditions: { '{$request.body.id}': '1' },
      drop: 'close',
      delay: 50,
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
  Given normalization returns an interval, empty conditions, and an array payload
  When mapAsyncExampleToRequest is called
  Then interval is forwarded, conditions are omitted, and the array body passes through
  */
  it('should map interval examples and omit empty conditions', () => {
    const payload = [{ orderId: 'grid-1' }];
    mockNormalizeAsyncExampleRequest.mockReturnValue({
      channel: '/qoden/OpenOrders',
      protocol: 'signalr',
      conditions: {},
      interval: 1000,
      headers: { 'x-first': 'a, b' },
      payload,
    });

    const result = mapAsyncExampleToRequest({
      channel: '/qoden/OpenOrders',
      protocol: 'signalr',
      interval: 1000,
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
  Given normalization returns only channel, protocol, and payload
  When mapAsyncExampleToRequest is called
  Then optional fields are omitted and the default response code is applied
  */
  it('should omit optional fields and default the response code', () => {
    mockNormalizeAsyncExampleRequest.mockReturnValue({
      channel: '/schema/user/updates',
      protocol: 'ws',
      payload: {},
    });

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
  Given normalization rejects the async parameters
  When mapAsyncExampleToRequest is called
  Then the normalization error propagates
  */
  it('should propagate normalization failures', () => {
    const failure = new OASMockValidationError({ message: 'Invalid async protocol' });
    mockNormalizeAsyncExampleRequest.mockImplementationOnce(() => {
      throw failure;
    });

    expect(() => mapAsyncExampleToRequest({ channel: '/ch', payload: {} })).toThrow(failure);
  });

  /*
  Scenario: Omitting the client-side kind discriminator from the wire request
  Given params with an explicit kind discriminator and normalized fields
  When mapAsyncExampleToRequest is called
  Then the mapped wire request does not contain kind
  */
  it('should omit kind from the wire request', () => {
    mockNormalizeAsyncExampleRequest.mockReturnValue({
      channel: '/ch',
      protocol: 'ws',
      payload: {},
      kind: 'event',
    } as never);

    const result = mapAsyncExampleToRequest({ channel: '/ch', kind: 'event', payload: {} });

    expect(mockNormalizeAsyncExampleRequest).toHaveBeenCalledWith({
      channel: '/ch',
      kind: 'event',
      payload: {},
    });
    expect(result).not.toHaveProperty('kind');
  });
});
