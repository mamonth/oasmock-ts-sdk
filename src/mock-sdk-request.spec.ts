/*
Scenario: Building mock request with fluent conditions
Given a MockSDKRequest builder
When chainable condition methods are called
Then conditions are accumulated and sent to server
*/

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OASMockValidationError } from './errors';
import type { MockSDK } from './mock-sdk';
import { MockSDKRequest } from './mock-sdk-request';
import type { IRequestConditions, IResponseData } from './types';

describe('MockSDKRequest', () => {
  const mockSetExample = vi.fn<MockSDK['setExample']>();
  const mockSdk = {
    setExample: mockSetExample,
  } as unknown as MockSDK;

  function firstSetExampleCall(): [IRequestConditions, IResponseData] {
    const call = mockSetExample.mock.calls[0];
    if (!call) {
      throw new Error('Expected setExample to be called');
    }
    return call;
  }

  beforeEach(() => {
    mockSetExample.mockClear();
  });

  describe('constructor', () => {
    /*
    Scenario: Creating request builder with initial conditions
    Given SDK instance and initial path/method conditions
    When MockSDKRequest is instantiated
    Then stores SDK reference and copies conditions
    */
    it('should store SDK reference and initial conditions', () => {
      const request = new MockSDKRequest(mockSdk, { path: '/test', method: 'POST' });
      expect(request.sdk).toBe(mockSdk);
      expect(request.conditions.path).toBe('/test');
      expect(request.conditions.method).toBe('POST');
    });

    /*
    Scenario: Rejecting malformed SDK dependencies at construction
    Given null, primitive, array, or object missing a callable setExample
    When MockSDKRequest is instantiated
    Then throws OASMockValidationError instead of deferring to respondWith
    */
    it.each<[string, unknown]>([
      ['null', null],
      ['undefined', undefined],
      ['number', 123],
      ['string', 'sdk'],
      ['array', []],
      ['missing setExample', {}],
      ['non-callable setExample', { setExample: 'not-a-function' }],
    ])('should reject %s SDK dependency', (_name, sdk) => {
      expect(() => new MockSDKRequest(sdk as never, { path: '/test' })).toThrow(
        OASMockValidationError
      );
    });
  });

  describe('withHeaders', () => {
    /*
    Scenario: Adding header conditions to request builder
    Given request builder and header record
    When withHeaders is called
    Then adds header runtime expressions to conditions
    */
    it('should add header conditions', () => {
      const request = new MockSDKRequest(mockSdk, { path: '/test' });
      request.withHeaders({ authorization: 'Bearer token', 'x-custom': 'value' });

      expect(request.conditions).toMatchObject({
        path: '/test',
        '{$request.header.authorization}': 'Bearer token',
        '{$request.header.x-custom}': 'value',
      });
    });

    /*
    Scenario: Adding array-valued headers
    Given request builder and header with array value
    When withHeaders is called
    Then joins array values with comma-space separator
    */
    it('should handle array header values', () => {
      const request = new MockSDKRequest(mockSdk, { path: '/test' });
      request.withHeaders({ accept: ['application/json', 'text/plain'] });

      expect(request.conditions['{$request.header.accept}']).toBe('application/json, text/plain');
    });

    /*
    Scenario: Chaining header condition methods
    Given request builder
    When withHeaders is called
    Then returns same instance for method chaining
    */
    it('should be chainable', () => {
      const request = new MockSDKRequest(mockSdk, { path: '/test' });
      const returned = request.withHeaders({ auth: 'token' });
      expect(returned).toBe(request);
    });
  });

  describe('withSearchParams', () => {
    /*
    Scenario: Adding query parameter conditions from Record
    Given request builder and query parameters as Record
    When withSearchParams is called
    Then adds query runtime expressions to conditions
    */
    it('should add query parameter conditions from Record', () => {
      const request = new MockSDKRequest(mockSdk, { path: '/test' });
      request.withSearchParams({ id: '123', filter: 'active' });

      expect(request.conditions).toMatchObject({
        path: '/test',
        '{$request.query.id}': '123',
        '{$request.query.filter}': 'active',
      });
    });

    /*
    Scenario: Adding query parameter conditions from URLSearchParams
    Given request builder and URLSearchParams instance
    When withSearchParams is called
    Then adds query runtime expressions to conditions
    */
    it('should add query parameter conditions from URLSearchParams', () => {
      const params = new URLSearchParams('id=123&filter=active');
      const request = new MockSDKRequest(mockSdk, { path: '/test' });
      request.withSearchParams(params);

      expect(request.conditions['{$request.query.id}']).toBe('123');
      expect(request.conditions['{$request.query.filter}']).toBe('active');
    });

    /*
    Scenario: Adding query parameters with array values
    Given request builder and query parameter with array value
    When withSearchParams is called
    Then joins array values with comma separator
    */
    it('should handle array values', () => {
      const request = new MockSDKRequest(mockSdk, { path: '/test' });
      request.withSearchParams({ tags: ['js', 'ts'] });

      expect(request.conditions['{$request.query.tags}']).toBe('js,ts');
    });

    /*
    Scenario: Adding query parameters from query string
    Given request builder and query string
    When withSearchParams is called
    Then parses string and adds query runtime expressions
    */
    it('should handle query string', () => {
      const request = new MockSDKRequest(mockSdk, { path: '/test' });
      request.withSearchParams('id=123&filter=active');

      expect(request.conditions['{$request.query.id}']).toBe('123');
      expect(request.conditions['{$request.query.filter}']).toBe('active');
    });

    /*
    Scenario: Adding query parameters from array of entries
    Given request builder and array of [key, value] pairs
    When withSearchParams is called
    Then adds query runtime expressions
    */
    it('should handle array of entries', () => {
      const request = new MockSDKRequest(mockSdk, { path: '/test' });
      request.withSearchParams([
        ['id', '123'],
        ['filter', 'active'],
      ]);

      expect(request.conditions['{$request.query.id}']).toBe('123');
      expect(request.conditions['{$request.query.filter}']).toBe('active');
    });

    /*
    Scenario: Adding query parameters from iterable (Map)
    Given request builder and Map instance
    When withSearchParams is called
    Then adds query runtime expressions
    */
    it('should handle iterable (Map)', () => {
      const request = new MockSDKRequest(mockSdk, { path: '/test' });
      const map = new Map([
        ['id', '123'],
        ['filter', 'active'],
      ]);
      request.withSearchParams(map);

      expect(request.conditions['{$request.query.id}']).toBe('123');
      expect(request.conditions['{$request.query.filter}']).toBe('active');
    });

    /*
    Scenario: Chaining query parameter condition methods
    Given request builder
    When withSearchParams is called
    Then returns same instance for method chaining
    */
    it('should be chainable', () => {
      const request = new MockSDKRequest(mockSdk, { path: '/test' });
      const returned = request.withSearchParams({ id: '123' });
      expect(returned).toBe(request);
    });
  });

  describe('withCookies', () => {
    /*
    Scenario: Adding cookie conditions to request builder
    Given request builder and cookie record
    When withCookies is called
    Then adds cookie runtime expressions to conditions
    */
    it('should add cookie conditions', () => {
      const request = new MockSDKRequest(mockSdk, { path: '/test' });
      request.withCookies({ session: 'abc123', uid: '42' });

      expect(request.conditions).toMatchObject({
        path: '/test',
        '{$request.cookie.session}': 'abc123',
        '{$request.cookie.uid}': '42',
      });
    });

    /*
    Scenario: Chaining cookie condition methods
    Given request builder
    When withCookies is called
    Then returns same instance for method chaining
    */
    it('should be chainable', () => {
      const request = new MockSDKRequest(mockSdk, { path: '/test' });
      const returned = request.withCookies({ session: 'abc' });
      expect(returned).toBe(request);
    });
  });

  describe('respondWith', () => {
    /*
    Scenario: Sending accumulated conditions to create example
    Given request builder with accumulated conditions
    When respondWith is called with response data
    Then calls SDK setExample with conditions and returns example ID
    */
    it('should call SDK setExample with accumulated conditions', async () => {
      const request = new MockSDKRequest(mockSdk, { path: '/test' })
        .withHeaders({ authorization: 'Bearer token' })
        .withSearchParams({ id: '123' });

      mockSetExample.mockResolvedValue('example-id');

      const responseData = { code: 201, body: { created: true } };
      const result = await request.respondWith(responseData);

      expect(mockSetExample).toHaveBeenCalledOnce();
      const [conditions, data] = firstSetExampleCall();
      expect(conditions.path).toBe('/test');
      expect(conditions['{$request.header.authorization}']).toBe('Bearer token');
      expect(conditions['{$request.query.id}']).toBe('123');
      expect(data).toEqual(responseData);
      expect(result).toBe('example-id');
    });

    /*
    Scenario: Forwarding ttl through fluent builder
    Given request builder and response data with ttl
    When respondWith is called
    Then passes ttl through to SDK setExample
    */
    it('should forward ttl to setExample', async () => {
      const request = new MockSDKRequest(mockSdk, { path: '/test' });
      mockSetExample.mockResolvedValue('example-id');

      const responseData = { code: 200, ttl: 30 };
      await request.respondWith(responseData);

      expect(mockSetExample).toHaveBeenCalledOnce();
      const [conditions, data] = firstSetExampleCall();
      expect(conditions.path).toBe('/test');
      expect(data).toEqual(responseData);
    });
  });

  describe('respondWithOnce', () => {
    /*
    Scenario: Creating one-time mock example
    Given request builder
    When respondWithOnce is called
    Then calls SDK setExample with once flag set to true
    */
    it('should call SDK setExample with once flag', async () => {
      const request = new MockSDKRequest(mockSdk, { path: '/test' });
      mockSetExample.mockResolvedValue('example-id');

      const responseData = { code: 200 };
      const result = await request.respondWithOnce(responseData);

      expect(mockSetExample).toHaveBeenCalledOnce();
      const [_conditions, data] = firstSetExampleCall();
      expect(data.once).toBe(true);
      expect(result).toBe('example-id');
    });
  });

  describe('typed condition builders', () => {
    /*
    Scenario: Adding body conditions via withBody
    Given a request builder
    When withBody is called with body field values
    Then body runtime-expression conditions are accumulated and chained
    */
    it('should add body conditions', () => {
      const request = new MockSDKRequest(mockSdk, { path: '/test' });
      const returned = request.withBody({ 'items.id': '1', kind: 'checkout' });

      expect(returned).toBe(request);
      expect(request.conditions).toMatchObject({
        path: '/test',
        '{$request.body.items.id}': '1',
        '{$request.body.kind}': 'checkout',
      });
    });

    /*
    Scenario: Adding state conditions via withState
    Given a request builder
    When withState is called with state values
    Then state runtime-expression conditions are accumulated
    */
    it('should add state conditions', () => {
      const request = new MockSDKRequest(mockSdk, { path: '/test' });
      request.withState({ counter: { increment: 1 }, flag: true });

      expect(request.conditions).toMatchObject({
        path: '/test',
        '{$state.counter}': { increment: 1 },
        '{$state.flag}': true,
      });
    });

    /*
    Scenario: Adding env conditions via withEnv
    Given a request builder
    When withEnv is called with string values
    Then env runtime-expression conditions are accumulated
    */
    it('should add env conditions', () => {
      const request = new MockSDKRequest(mockSdk, { path: '/test' });
      request.withEnv({ API_KEY: 'secret', REGION: 'eu' });

      expect(request.conditions).toMatchObject({
        path: '/test',
        '{$env.API_KEY}': 'secret',
        '{$env.REGION}': 'eu',
      });
    });

    /*
    Scenario: Adding an arbitrary typed condition via withCondition
    Given a request builder, condition type, key, and value
    When withCondition is called
    Then the runtime-expression condition is accumulated and chained
    */
    it.each<[string, 'query' | 'header' | 'event', string, unknown, string]>([
      ['query', 'query', 'id', '123', '{$request.query.id}'],
      ['header', 'header', 'x-tenant', 'acme', '{$request.header.x-tenant}'],
      ['event', 'event', 'name', 'user.created', '{$event.name}'],
    ])('should add %s condition', (_label, type, key, value, expectedKey) => {
      const request = new MockSDKRequest(mockSdk, { path: '/test' });
      const returned = request.withCondition(type, key, value);

      expect(returned).toBe(request);
      expect(request.conditions[expectedKey]).toEqual(value);
    });

    /*
    Scenario: Rejecting malformed condition builder arguments
    Given null, arrays, primitives, or invalid value shapes
    When withBody, withState, withEnv, or withCondition is called
    Then throws OASMockValidationError instead of a raw TypeError
    */
    it.each<[string, () => unknown]>([
      ['withBody(null)', () => new MockSDKRequest(mockSdk, { path: '/x' }).withBody(null as never)],
      ['withBody(array)', () => new MockSDKRequest(mockSdk, { path: '/x' }).withBody([] as never)],
      [
        'withState(null)',
        () => new MockSDKRequest(mockSdk, { path: '/x' }).withState(null as never),
      ],
      ['withEnv(null)', () => new MockSDKRequest(mockSdk, { path: '/x' }).withEnv(null as never)],
      [
        'withEnv(number)',
        () => new MockSDKRequest(mockSdk, { path: '/x' }).withEnv({ A: 1 } as never),
      ],
      [
        'withBody(array value)',
        () => new MockSDKRequest(mockSdk, { path: '/x' }).withBody({ a: [] }),
      ],
      [
        'withCondition bad type',
        () => new MockSDKRequest(mockSdk, { path: '/x' }).withCondition('bad' as never, 'k', 'v'),
      ],
      [
        'withCondition bad value',
        () => new MockSDKRequest(mockSdk, { path: '/x' }).withCondition('query', 'k', []),
      ],
    ])('should reject %s', (_label, call) => {
      expect(call).toThrow(OASMockValidationError);
    });
  });

  describe('input validation', () => {
    /*
    Scenario: Rejecting malformed header maps
    Given null, arrays, primitives, or invalid header values
    When withHeaders is called
    Then throws OASMockValidationError instead of a raw TypeError
    */
    it.each<[string, unknown]>([
      ['null', null],
      ['array', []],
      ['string', 'headers'],
      ['number', 1],
      ['non-string value', { x: 1 }],
      ['mixed array value', { x: ['a', 2] }],
    ])('withHeaders should reject %s', (_name, headers) => {
      const request = new MockSDKRequest(mockSdk, { path: '/test' });
      expect(() => request.withHeaders(headers as never)).toThrow(OASMockValidationError);
    });

    /*
    Scenario: Rejecting malformed cookie maps
    Given null, arrays, primitives, or non-string cookie values
    When withCookies is called
    Then throws OASMockValidationError instead of a raw TypeError
    */
    it.each<[string, unknown]>([
      ['null', null],
      ['array', []],
      ['string', 'cookies'],
      ['number', 1],
      ['non-string value', { session: 1 }],
    ])('withCookies should reject %s', (_name, cookies) => {
      const request = new MockSDKRequest(mockSdk, { path: '/test' });
      expect(() => request.withCookies(cookies as never)).toThrow(OASMockValidationError);
    });

    /*
    Scenario: Rejecting malformed search parameter inputs
    Given null, primitives, or malformed entry arrays/objects
    When withSearchParams is called
    Then throws OASMockValidationError instead of a raw TypeError
    */
    it.each<[string, unknown]>([
      ['null', null],
      ['number', 1],
      ['boolean', true],
      ['malformed array entry', ['bad']],
      ['array entry with missing value', [['id']]],
      ['non-string record value', { id: 1 }],
      ['non-string array entry', { id: ['a', 2] }],
    ])('withSearchParams should reject %s', (_name, params) => {
      const request = new MockSDKRequest(mockSdk, { path: '/test' });
      expect(() => request.withSearchParams(params as never)).toThrow(OASMockValidationError);
    });

    /*
    Scenario: Delegating respondWith response validation to the SDK boundary
    Given null, array, or string response data
    When respondWith is called
    Then the raw response data is forwarded to setExample without builder validation
    */
    it.each<[string, unknown]>([
      ['null', null],
      ['array', []],
      ['string', 'data'],
    ])('respondWith should delegate %s response data to setExample', async (_name, responseData) => {
      const request = new MockSDKRequest(mockSdk, { path: '/test' });
      mockSetExample.mockResolvedValue('example-id');

      const result = await request.respondWith(responseData as never);

      expect(result).toBe('example-id');
      expect(mockSetExample).toHaveBeenCalledWith({ path: '/test' }, responseData);
    });

    /*
    Scenario: Rejecting malformed respondWithOnce response data before merging once
    Given null, array, or string response data
    When respondWithOnce is called
    Then it rejects with OASMockValidationError without calling setExample
    */
    it.each<[string, unknown]>([
      ['null', null],
      ['array', []],
      ['string', 'data'],
    ])('respondWithOnce should reject %s response data', async (_name, responseData) => {
      const request = new MockSDKRequest(mockSdk, { path: '/test' });

      await expect(request.respondWithOnce(responseData as never)).rejects.toBeInstanceOf(
        OASMockValidationError
      );
      await expect(request.respondWithOnce(responseData as never)).rejects.toThrow(
        'Response data must be a non-null object'
      );
      expect(mockSetExample).not.toHaveBeenCalled();
    });
  });
});
