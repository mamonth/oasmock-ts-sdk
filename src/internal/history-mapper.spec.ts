/*
Scenario: Parsing server request-history records and responses
Given raw server history records and response containers
When history mapping runs
Then valid fields are copied sparsely, enums are validated, and malformed data rejects
*/

import { describe, expect, it, vi } from 'vitest';
import { OASMockApiError, OASMockValidationError } from '../errors';
import {
  mapHistoryItem,
  mapHistoryOptionsToGetRequestsData,
  mapRequestHistoryResponse,
  mapValidatedHistoryOptionsToGetRequestsData,
} from './history-mapper';

describe('mapHistoryItem', () => {
  /*
  Scenario: Mapping a complete server history record
  Given a history record with every supported field
  When mapHistoryItem runs
  Then fields are copied and validated enums are preserved
  */
  it('should map all present fields', () => {
    const item = {
      seq: 3,
      ts: 1000,
      url: '/orders?x=1',
      method: 'async',
      protocol: 'ws',
      direction: 'out',
      resolvedPath: '/orders/42',
      responseCode: 201,
      delay: 25,
      body: { ok: true },
      headers: { 'x-a': '1' },
    };

    expect(mapHistoryItem(item)).toEqual(item);
  });

  /*
  Scenario: Omitting absent optional fields
  Given sparse server records
  When mapHistoryItem runs
  Then absent and undefined fields are omitted from the result
  */
  it.each<[string, Record<string, unknown>, string[]]>([
    ['empty record', {}, []],
    [
      'selected fields',
      { seq: 1, method: 'GET', responseCode: 200 },
      ['seq', 'method', 'responseCode'],
    ],
  ])('should map %s sparsely', (_name, item, keys) => {
    const result = mapHistoryItem(item);

    expect(Object.keys(result)).toEqual(keys);
    expect(result).toMatchObject(item);
  });

  /*
  Scenario: Omitting an explicitly undefined body
  Given a history record whose body is undefined
  When mapHistoryItem runs
  Then the body field is omitted like any other absent field
  */
  it('should omit undefined body', () => {
    const result = mapHistoryItem({ url: '/ping', body: undefined });

    expect(result).toEqual({ url: '/ping' });
    expect(result).not.toHaveProperty('body');
  });

  /*
  Scenario: Accepting valid values for typed history fields
  Given records with string and array headers, body variants, and numeric metadata
  When mapHistoryItem runs
  Then the record is mapped without transformation
  */
  it.each<[string, Record<string, unknown>]>([
    ['string body', { body: 'text' }],
    ['number body', { body: 42 }],
    ['boolean body', { body: false }],
    ['array body', { body: [1, 'two', { three: true }] }],
    ['object body', { body: { nested: { ok: true } } }],
    ['null body', { body: null }],
    ['string array header', { headers: { accept: ['application/json', 'text/plain'] } }],
    ['zero integer metadata', { seq: 0, ts: 0, responseCode: 0, delay: 0 }],
  ])('should accept %s', (_name, item) => {
    expect(mapHistoryItem(item)).toEqual(item);
  });

  /*
  Scenario: Preserving a server null body sparsely
  Given a history record with an explicit null body
  When mapHistoryItem runs
  Then the body field is retained with its null value
  */
  it('should preserve null body', () => {
    const result = mapHistoryItem({ url: '/ping', body: null });

    expect(result).toEqual({ url: '/ping', body: null });
    expect(result).toHaveProperty('body', null);
  });

  /*
  Scenario: Rejecting malformed history records and enum fields
  Given non-object records or invalid method, protocol, and direction values
  When mapHistoryItem runs
  Then it rejects with OASMockApiError carrying details
  */
  it.each<[string, unknown]>([
    ['null record', null],
    ['array record', []],
    ['string record', 'record'],
    ['invalid method', { method: 'post' }],
    ['invalid protocol', { protocol: 'ftp' }],
    ['invalid direction', { direction: 'sideways' }],
  ])('should reject %s', (_name, item) => {
    expect(() => mapHistoryItem(item)).toThrow(OASMockApiError);
  });

  /*
  Scenario: Rejecting malformed typed history fields
  Given records with invalid integer, string, body, or headers field values
  When mapHistoryItem runs
  Then it rejects with OASMockApiError naming the field and carrying the record
  */
  it.each<[string, Record<string, unknown>, string]>([
    ['string seq', { seq: '1' }, 'Invalid request history seq: expected a finite integer'],
    ['fractional seq', { seq: 1.5 }, 'Invalid request history seq: expected a finite integer'],
    [
      'infinite seq',
      { seq: Number.POSITIVE_INFINITY },
      'Invalid request history seq: expected a finite integer',
    ],
    ['non-number ts', { ts: '1000' }, 'Invalid request history ts: expected a finite integer'],
    ['NaN ts', { ts: Number.NaN }, 'Invalid request history ts: expected a finite integer'],
    ['non-string url', { url: 42 }, 'Invalid request history url: expected a string'],
    [
      'non-string resolvedPath',
      { resolvedPath: null },
      'Invalid request history resolvedPath: expected a string',
    ],
    [
      'string responseCode',
      { responseCode: '200' },
      'Invalid request history responseCode: expected a finite integer',
    ],
    [
      'fractional responseCode',
      { responseCode: 200.5 },
      'Invalid request history responseCode: expected a finite integer',
    ],
    ['string delay', { delay: '25' }, 'Invalid request history delay: expected a finite integer'],
    [
      'fractional delay',
      { delay: 0.5 },
      'Invalid request history delay: expected a finite integer',
    ],
    [
      'null headers',
      { headers: null },
      'Invalid request history headers: expected an object of string or string-array values',
    ],
    [
      'array headers',
      { headers: [] },
      'Invalid request history headers: expected an object of string or string-array values',
    ],
    [
      'string headers',
      { headers: 'accept' },
      'Invalid request history headers: expected an object of string or string-array values',
    ],
    [
      'non-plain headers',
      { headers: new Date() },
      'Invalid request history headers: expected an object of string or string-array values',
    ],
    [
      'non-string header value',
      { headers: { 'x-a': 1 } },
      'Invalid request history headers: expected an object of string or string-array values',
    ],
    [
      'malformed header array value',
      { headers: { accept: ['a', 2] } },
      'Invalid request history headers: expected an object of string or string-array values',
    ],
    [
      'infinite body',
      { body: Number.POSITIVE_INFINITY },
      'Invalid request history body: expected a string, finite number, boolean, array, object, or null',
    ],
    [
      'function body',
      { body: () => 'text' },
      'Invalid request history body: expected a string, finite number, boolean, array, object, or null',
    ],
  ])('should reject malformed %s', (_name, item, message) => {
    const error = (() => {
      try {
        mapHistoryItem(item);
      } catch (reason) {
        return reason;
      }
      return undefined;
    })();

    expect(error).toBeInstanceOf(OASMockApiError);
    expect(error).toMatchObject({ message, details: item });
  });
});

describe('mapRequestHistoryResponse', () => {
  /*
  Scenario: Mapping edge-case history response containers
  Given undefined or empty history responses
  When mapRequestHistoryResponse runs
  Then it returns an empty item list
  */
  it.each<[string, unknown]>([
    ['undefined response', undefined],
    ['absent data', {}],
    ['empty data', { data: [] }],
  ])('should map %s to an empty list', (_name, response) => {
    expect(mapRequestHistoryResponse(response)).toEqual([]);
  });

  /*
  Scenario: Mapping a history response list
  Given a valid data array of server records
  When mapRequestHistoryResponse runs
  Then mapped items are returned in order
  */
  it('should map response items', () => {
    const result = mapRequestHistoryResponse({
      data: [
        { url: '/a', method: 'GET' },
        { url: '/b', method: 'async' },
      ],
    });

    expect(result).toEqual([
      { url: '/a', method: 'GET' },
      { url: '/b', method: 'async' },
    ]);
  });

  /*
  Scenario: Rejecting malformed history response containers
  Given primitive responses or non-array data fields
  When mapRequestHistoryResponse runs
  Then it rejects with OASMockApiError
  */
  it.each<[string, unknown]>([
    ['array response', []],
    ['primitive response', 'items'],
    ['string data', { data: 'items' }],
    ['malformed item', { data: [null] }],
  ])('should reject %s', (_name, response) => {
    expect(() => mapRequestHistoryResponse(response)).toThrow(OASMockApiError);
  });
});

describe('mapValidatedHistoryOptionsToGetRequestsData', () => {
  /*
  Scenario: Mapping already-validated history options
  Given validated history options with filters and field maps
  When mapValidatedHistoryOptionsToGetRequestsData is called
  Then the wire query is produced directly without re-validation
  */
  it('should map prevalidated options directly', () => {
    expect(
      mapValidatedHistoryOptionsToGetRequestsData({
        path: '/orders',
        order: 'desc',
        limit: 1,
        bodyFields: { kind: 'checkout' },
      })
    ).toEqual({
      path: '/orders',
      order: 'desc',
      limit: 1,
      'body.kind': 'checkout',
    });
  });

  /*
  Scenario: Mapping undefined validated history options
  Given undefined validated options
  When mapValidatedHistoryOptionsToGetRequestsData is called
  Then returns undefined
  */
  it('should return undefined for undefined options', () => {
    expect(mapValidatedHistoryOptionsToGetRequestsData(undefined)).toBeUndefined();
  });
});

describe('mapHistoryOptionsToGetRequestsData', () => {
  /*
  Scenario: Mapping empty history options
  Given undefined options
  When mapHistoryOptionsToGetRequestsData is called
  Then returns undefined
  */
  it('should return undefined for undefined options', () => {
    expect(mapHistoryOptionsToGetRequestsData()).toBeUndefined();
  });

  /*
  Scenario: Mapping history options with basic filters
  Given options with path and limit
  When mapHistoryOptionsToGetRequestsData is called
  Then returns a query object with path and limit
  */
  it('should map basic filter options', () => {
    expect(mapHistoryOptionsToGetRequestsData({ path: '/test', limit: 10 })).toEqual({
      path: '/test',
      limit: 10,
    });
  });

  /*
  Scenario: Mapping history v2 filters
  Given filter options including body and query fields
  When mapHistoryOptionsToGetRequestsData is called
  Then maps camelCase options to wire query parameters
  */
  it('should map history v2 options', () => {
    const result = mapHistoryOptionsToGetRequestsData({
      pathGlob: '/orders/*',
      pathPrefix: '/orders',
      method: 'async',
      protocol: 'ws',
      responseCode: 201,
      bodyFields: { 'items.id': '1', kind: 'checkout' },
      queryFields: { page: '2' },
      order: 'asc',
      fromSeq: 42,
    });

    expect(result).toEqual({
      path_glob: '/orders/*',
      path_prefix: '/orders',
      method: 'async',
      protocol: 'ws',
      response_code: 201,
      'body.items.id': '1',
      'body.kind': 'checkout',
      'query.page': '2',
      order: 'asc',
      from_seq: 42,
    });
  });

  /*
  Scenario: Encoding field names in history query filters
  Given bodyFields and queryFields with reserved query characters
  When mapHistoryOptionsToGetRequestsData is called
  Then field names are percent-encoded while dotted paths stay unchanged
  */
  it('should percent-encode field filter names', () => {
    expect(
      mapHistoryOptionsToGetRequestsData({
        bodyFields: { 'items.id': '1', 'a&b': 'x' },
        queryFields: { 'a&b': 'y', 'filter=name': 'z', 'a b': 'w' },
      })
    ).toEqual({
      'body.items.id': '1',
      'body.a%26b': 'x',
      'query.a%26b': 'y',
      'query.filter%3Dname': 'z',
      'query.a%20b': 'w',
    });
  });

  /*
  Scenario: Rejecting empty history field filter names
  Given bodyFields or queryFields with empty or whitespace-only keys
  When mapHistoryOptionsToGetRequestsData is called
  Then throws a validation error naming the body or query field
  */
  it.each<[string, Record<string, unknown>, string]>([
    ['empty body field', { bodyFields: { '': 'x' } }, 'Invalid body field filter ""'],
    ['whitespace body field', { bodyFields: { '   ': 'x' } }, 'Invalid body field filter "   "'],
    ['empty query field', { queryFields: { '': 'x' } }, 'Invalid query field filter ""'],
    [
      'whitespace query field',
      { queryFields: { '\t\n': 'x' } },
      'Invalid query field filter "\t\n"',
    ],
  ])('should reject %s', (_name, options, message) => {
    expect(() =>
      mapHistoryOptionsToGetRequestsData(
        options as unknown as Parameters<typeof mapHistoryOptionsToGetRequestsData>[0]
      )
    ).toThrow(new OASMockValidationError(`${message}: field name must not be empty`));
  });

  /*
  Scenario: Mapping history options with relative time strings
  Given options with relative time strings since and till
  When mapHistoryOptionsToGetRequestsData is called
  Then converts relative times to absolute timestamps
  */
  it('should convert relative time strings to timestamps', () => {
    const now = Date.now();
    const result = mapHistoryOptionsToGetRequestsData({ since: '-10s', till: '+1h' });

    expect(result).toHaveProperty('time_from');
    expect(result).toHaveProperty('time_till');
    expect(typeof result?.time_from).toBe('number');
    expect(typeof result?.time_till).toBe('number');
    expect(result?.time_from).toBeLessThan(now);
    expect(result?.time_from).toBeGreaterThan(now - 11000);
    expect(result?.time_till).toBeGreaterThan(now);
    expect(result?.time_till).toBeLessThan(now + 3601000);
  });

  /*
  Scenario: Mapping history options with absolute timestamps
  Given options with numeric since and till
  When mapHistoryOptionsToGetRequestsData is called
  Then passes numeric values unchanged
  */
  it('should pass numeric timestamps unchanged', () => {
    expect(mapHistoryOptionsToGetRequestsData({ since: 1234567890, till: 9876543210 })).toEqual({
      time_from: 1234567890,
      time_till: 9876543210,
    });
  });

  /*
  Scenario: Mapping history options with mixed time values
  Given options with relative since and numeric till
  When mapHistoryOptionsToGetRequestsData is called
  Then converts relative since and passes numeric till unchanged
  */
  it('should handle mixed relative and absolute times', () => {
    const now = Date.now();
    const result = mapHistoryOptionsToGetRequestsData({ since: '-5m', till: 9876543210 });

    expect(result?.time_from).toBeLessThan(now);
    expect(result?.time_till).toBe(9876543210);
  });

  /*
  Scenario: Mapping history options with undefined time values
  Given options with undefined since or till
  When mapHistoryOptionsToGetRequestsData is called
  Then omits undefined values
  */
  it('should omit undefined time values', () => {
    const result = mapHistoryOptionsToGetRequestsData({
      path: '/test',
      since: undefined,
      till: undefined,
    });

    expect(result).toEqual({ path: '/test' });
    expect(result).not.toHaveProperty('time_from');
    expect(result).not.toHaveProperty('time_till');
  });

  /*
  Scenario: Parsing invalid relative time strings
  Given invalid or malformed relative time strings
  When mapHistoryOptionsToGetRequestsData is called
  Then throws an informative validation error
  */
  it.each(['invalid', '10'])('should reject relative time %s', (since) => {
    expect(() => mapHistoryOptionsToGetRequestsData({ since })).toThrow(
      `Invalid relative time format: ${since}. Expected format like '-10s', '+2h'`
    );
  });

  /*
  Scenario: Parsing relative time with zero amount
  Given relative time with a zero amount
  When mapHistoryOptionsToGetRequestsData is called
  Then the timestamp equals the current time
  */
  it('should handle zero amount', () => {
    const mockNow = 1234567890;
    const spy = vi.spyOn(Date, 'now').mockReturnValue(mockNow);
    try {
      expect(mapHistoryOptionsToGetRequestsData({ since: '-0s' })?.time_from).toBe(mockNow);
    } finally {
      spy.mockRestore();
    }
  });

  /*
  Scenario: Parsing relative time with different units
  Given relative time strings using s, m, h, and d units
  When mapHistoryOptionsToGetRequestsData is called
  Then each unit converts with the correct multiplier
  */
  it.each([
    ['-30s', 30_000],
    ['-2m', 120_000],
    ['-3h', 10_800_000],
    ['-1d', 86_400_000],
  ] as const)('should convert relative time %s', (since, offsetMs) => {
    const mockNow = 1_700_000_000_000;
    const spy = vi.spyOn(Date, 'now').mockReturnValue(mockNow);
    try {
      expect(mapHistoryOptionsToGetRequestsData({ since })?.time_from).toBe(mockNow - offsetMs);
    } finally {
      spy.mockRestore();
    }
  });

  /*
  Scenario: Parsing relative time with positive offset
  Given relative time with a positive sign
  When mapHistoryOptionsToGetRequestsData is called
  Then returns a future timestamp
  */
  it('should handle positive offset (future time)', () => {
    const now = Date.now();
    const result = mapHistoryOptionsToGetRequestsData({ till: '+30s' });

    expect(result?.time_till).toBeGreaterThan(now);
    expect(result?.time_till).toBeLessThan(now + 31000);
  });

  /*
  Scenario: Treating an empty relative time string as omitted
  Given an empty relative time string
  When mapHistoryOptionsToGetRequestsData is called
  Then the time filter is omitted
  */
  it('should treat empty string as undefined', () => {
    expect(mapHistoryOptionsToGetRequestsData({ since: '' })).not.toHaveProperty('time_from');
  });

  /*
  Scenario: Rejecting non-object history options
  Given null, string, number, or array options
  When mapHistoryOptionsToGetRequestsData is called
  Then throws OASMockValidationError
  */
  it.each([
    ['null', null],
    ['string', 'options'],
    ['number', 1],
    ['array', []],
  ])('should reject %s history options', (_name, options) => {
    expect(() =>
      mapHistoryOptionsToGetRequestsData(
        options as unknown as Parameters<typeof mapHistoryOptionsToGetRequestsData>[0]
      )
    ).toThrow(OASMockValidationError);
  });

  /*
  Scenario: Rejecting invalid history option values and unknown keys
  Given invalid enums, numeric bounds, runtime types, time types, or unknown keys
  When mapHistoryOptionsToGetRequestsData is called
  Then throws OASMockValidationError
  */
  it.each<[string, Record<string, unknown>]>([
    ['invalid method', { method: 'post' }],
    ['invalid protocol', { protocol: 'ftp' }],
    ['invalid order', { order: 'newest' }],
    ['non-integer response code', { responseCode: 200.5 }],
    ['string response code', { responseCode: '200' }],
    ['null response code', { responseCode: null }],
    ['boolean response code', { responseCode: true }],
    ['limit zero', { limit: 0 }],
    ['limit above max', { limit: 1001 }],
    ['fractional limit', { limit: 1.5 }],
    ['string limit', { limit: '10' }],
    ['null limit', { limit: null }],
    ['negative offset', { offset: -1 }],
    ['fractional offset', { offset: 1.5 }],
    ['string offset', { offset: '0' }],
    ['boolean offset', { offset: false }],
    ['negative fromSeq', { fromSeq: -1 }],
    ['fractional fromSeq', { fromSeq: 1.5 }],
    ['string fromSeq', { fromSeq: '5' }],
    ['null fromSeq', { fromSeq: null }],
    ['object since', { since: {} }],
    ['null till', { till: null }],
    ['boolean since', { since: true }],
    ['fractional since', { since: 1.5 }],
    ['non-string path', { path: 1 }],
    ['unknown option', { unknown: 'value' }],
  ])('should reject %s', (_name, options) => {
    expect(() =>
      mapHistoryOptionsToGetRequestsData(
        options as Parameters<typeof mapHistoryOptionsToGetRequestsData>[0]
      )
    ).toThrow(OASMockValidationError);
  });

  /*
  Scenario: Rejecting non-object history field filter maps
  Given non-object bodyFields or queryFields values
  When mapHistoryOptionsToGetRequestsData is called
  Then throws OASMockValidationError
  */
  it.each([
    ['null bodyFields', { bodyFields: null }],
    ['array bodyFields', { bodyFields: [] }],
    ['string bodyFields', { bodyFields: 'kind' }],
    ['number queryFields', { queryFields: 1 }],
    ['null queryFields', { queryFields: null }],
    ['array queryFields', { queryFields: [] }],
  ])('should reject %s', (_name, options) => {
    expect(() =>
      mapHistoryOptionsToGetRequestsData(
        options as unknown as Parameters<typeof mapHistoryOptionsToGetRequestsData>[0]
      )
    ).toThrow(OASMockValidationError);
  });

  /*
  Scenario: Rejecting array values in history field filters
  Given bodyFields or queryFields containing an array value
  When mapHistoryOptionsToGetRequestsData is called
  Then throws a validation error naming the invalid filter
  */
  it.each<[string, Record<string, unknown>, string]>([
    ['body', { bodyFields: { 'items.id': ['1', '2'] } }, 'Invalid body field filter "items.id"'],
    ['query', { queryFields: { page: ['1', '2'] } }, 'Invalid query field filter "page"'],
  ])('should reject array values in %s fields', (_name, options, message) => {
    expect(() =>
      mapHistoryOptionsToGetRequestsData(
        options as Parameters<typeof mapHistoryOptionsToGetRequestsData>[0]
      )
    ).toThrow(new OASMockValidationError(`${message}: filters must be string values`));
  });

  /*
  Scenario: Accepting valid boundary history options
  Given valid enum values, limit bounds, zero offsets and cursors, and time types
  When mapHistoryOptionsToGetRequestsData is called
  Then mapping succeeds
  */
  it('should accept valid boundary history options', () => {
    const result = mapHistoryOptionsToGetRequestsData({
      method: 'async',
      protocol: 'signalr',
      order: 'asc',
      responseCode: 0,
      limit: 1000,
      offset: 0,
      fromSeq: 0,
      since: 0,
      till: '0s',
    });

    expect(result).toMatchObject({
      method: 'async',
      protocol: 'signalr',
      order: 'asc',
      response_code: 0,
      limit: 1000,
      offset: 0,
      from_seq: 0,
      time_from: 0,
    });
  });
});
