import { describe, expect, it } from 'vitest';
import { OASMockValidationError } from '../../errors';
import type { IStreamFilters } from '../../types';
import type { INormalizedStreamFilters } from './filter-normalize';
import {
  clearGlobRegexCache,
  GLOB_REGEX_CACHE_MAX_ENTRIES,
  getGlobRegexCacheSize,
  hasGlobRegexCacheEntry,
  matchGlob,
  normalizeStreamFilters,
  validateStreamFilters,
} from './filter-normalize';

describe('stream filter normalization', () => {
  /*
  Scenario: Normalizing scalar filters and field maps
  Given a filter object with scalar values and body/query field maps
  When normalizeStreamFilters is called
  Then every defined filter is converted into array or field-map form
  */
  it('should normalize scalar filters and field maps', () => {
    const normalized = normalizeStreamFilters({
      events: 'user.created',
      types: ['request', 'response'],
      methods: 'GET',
      bodyFields: { kind: 'x' },
      queryFields: { page: ['1', '2'] },
    });

    expect(normalized).toEqual({
      events: ['user.created'],
      types: ['request', 'response'],
      methods: ['GET'],
      bodyFields: { kind: ['x'] },
      queryFields: { page: ['1', '2'] },
    });
  });

  /*
  Scenario: Normalizing an empty event selector
  Given a filter object with an empty event name
  When normalizeStreamFilters is called
  Then the empty event name is normalized to the wildcard
  */
  it('should normalize an empty event selector to wildcard', () => {
    const normalized = normalizeStreamFilters({ events: ['', 'user.created'] });

    expect(normalized).toEqual({ events: ['*', 'user.created'] });
  });

  /*
  Scenario: Dropping undefined and empty filter fields
  Given a filter object with empty arrays and empty field maps
  When normalizeStreamFilters is called
  Then omitted fields are not present in the normalized result
  */
  it('should omit empty filters', () => {
    const normalized = normalizeStreamFilters({
      events: [],
      bodyFields: { kind: [] },
      queryFields: {},
    });

    expect(normalized).toEqual({});
  });

  /*
  Scenario: Rejecting an invalid protocol filter
  Given a normalized filter with an unknown protocol
  When validateStreamFilters is called
  Then the protocol is rejected with a validation error
  */
  it('should reject invalid protocol filters', () => {
    const validate = () => validateStreamFilters({ protocols: ['ftp'] });

    expect(validate).toThrow(OASMockValidationError);
    expect(validate).toThrow('Invalid protocol filter: ftp');
  });

  /*
  Scenario: Rejecting a non-integer response code filter
  Given a normalized filter with a fractional status code
  When validateStreamFilters is called
  Then the response code is rejected with a validation error
  */
  it('should reject invalid response code filters', () => {
    const validate = () => validateStreamFilters({ responseCodes: [200.5] });

    expect(validate).toThrow(OASMockValidationError);
    expect(validate).toThrow('Invalid responseCode filter: 200.5');
  });

  /*
  Scenario: Normalizing plural filters and field maps like the server parser
  Given a filter object with padded plural values, blank entries, and raw events
  When normalizeStreamFilters is called
  Then plural and field-map values are trimmed, blanks are dropped, channels drop only blanks,
  and events keep raw values with an empty event mapped to wildcard
  */
  it('should trim plural filters and field values while preserving event and channel raw values', () => {
    const normalized = normalizeStreamFilters({
      events: ['', ' user.created '],
      channels: ['/a', '', ' /b '],
      types: [' request.* ', '', '   '],
      methods: ' POST ',
      paths: [' /a ', ''],
      pathGlobs: [' /a/* '],
      pathPrefixes: [' /a ', ''],
      protocols: [' http ', ''],
      bodyFields: { kind: [' x ', '', 'y '] },
      queryFields: { page: ' 1 ' },
    } as unknown as IStreamFilters);

    expect(normalized).toEqual({
      events: ['*', ' user.created '],
      channels: ['/a', ' /b '],
      types: ['request.*'],
      methods: ['POST'],
      paths: ['/a'],
      pathGlobs: ['/a/*'],
      pathPrefixes: ['/a'],
      protocols: ['http'],
      bodyFields: { kind: ['x', 'y'] },
      queryFields: { page: ['1'] },
    });
  });

  /*
  Scenario: Rejecting null and non-object stream filter inputs
  Given null, undefined, primitive, and array filter inputs
  When normalizeStreamFilters is called
  Then each input throws OASMockValidationError
  */
  it.each([
    ['null', null],
    ['undefined', undefined],
    ['string', 'request'],
    ['array', []],
  ])('should reject %s filter input', (_name, value) => {
    const normalize = () => normalizeStreamFilters(value as unknown as IStreamFilters);

    expect(normalize).toThrow(OASMockValidationError);
  });

  /*
  Scenario: Rejecting structurally invalid filter fields during normalization
  Given filter objects whose fields have non-string or non-object shapes
  When normalizeStreamFilters is called
  Then each input throws OASMockValidationError
  */
  it.each([
    ['non-array types', { types: 123 }],
    ['non-string type entry', { types: ['request', 1] }],
    ['non-number response code entry', { responseCodes: [200, '500'] }],
    ['array bodyFields', { bodyFields: [] }],
    ['non-string queryFields value', { queryFields: { page: 1 } }],
    ['object methods', { methods: {} }],
    ['non-string channel entry', { channels: [1] }],
  ])('should reject %s during normalization', (_name, filters) => {
    const normalize = () => normalizeStreamFilters(filters as unknown as IStreamFilters);

    expect(normalize).toThrow(OASMockValidationError);
  });

  /*
  Scenario: Validating all normalized string-list filter fields at runtime
  Given filter objects where a string-list field is not a string array
  When validateStreamFilters is called
  Then each invalid field throws OASMockValidationError
  */
  it.each([
    ['events', { events: 'user.created' }],
    ['channels', { channels: [1] }],
    ['types', { types: 'request' }],
    ['methods', { methods: [null] }],
    ['paths', { paths: {} }],
    ['pathGlobs', { pathGlobs: [true] }],
    ['pathPrefixes', { pathPrefixes: '/users' }],
    ['protocols', { protocols: [123] }],
  ])('should reject invalid %s field shape', (_name, filters) => {
    const validate = () => validateStreamFilters(filters as unknown as INormalizedStreamFilters);

    expect(validate).toThrow(OASMockValidationError);
  });

  /*
  Scenario: Validating response code and field-map filter shapes at runtime
  Given filter objects with invalid response code or body/query field values
  When validateStreamFilters is called
  Then each invalid shape throws OASMockValidationError
  */
  it.each([
    ['non-array responseCodes', { responseCodes: '200' }],
    ['non-number responseCodes entry', { responseCodes: [200, '500'] }],
    ['array bodyFields', { bodyFields: [] }],
    ['non-string bodyFields value', { bodyFields: { kind: 1 } }],
    ['array queryFields', { queryFields: [] }],
    ['non-string queryFields entry', { queryFields: { page: [1] } }],
  ])('should reject invalid %s shape', (_name, filters) => {
    const validate = () => validateStreamFilters(filters as unknown as INormalizedStreamFilters);

    expect(validate).toThrow(OASMockValidationError);
  });

  /*
  Scenario: Accepting string scalar and string-array field-map values in validation
  Given body and query field maps using scalar and array string values
  When validateStreamFilters is called
  Then validation passes
  */
  it('should accept string and string-array field-map values', () => {
    const validate = () =>
      validateStreamFilters({
        bodyFields: { kind: 'checkout' },
        queryFields: { page: ['1', '2'] },
      } as unknown as INormalizedStreamFilters);

    expect(validate).not.toThrow();
  });

  /*
  Scenario: Bounding the glob regex cache at its configured limit
  Given more distinct glob patterns than the cache limit
  When matchGlob is called for each pattern
  Then the cache size never exceeds the configured maximum
  */
  it('should bound the glob regex cache size', () => {
    clearGlobRegexCache();
    const total = GLOB_REGEX_CACHE_MAX_ENTRIES + 10;
    for (let index = 0; index < total; index += 1) {
      matchGlob(`pattern-${index}*`, `pattern-${index}x`);
    }

    expect(getGlobRegexCacheSize()).toBe(GLOB_REGEX_CACHE_MAX_ENTRIES);
  });

  /*
  Scenario: Evicting the least recently used glob regex
  Given a full glob regex cache with one pattern refreshed by a cache hit
  When one more distinct pattern is matched
  Then the refreshed pattern remains cached while the least recently used entry is evicted
  */
  it('should evict the least recently used glob regex after refresh', () => {
    clearGlobRegexCache();
    for (let index = 0; index < GLOB_REGEX_CACHE_MAX_ENTRIES; index += 1) {
      matchGlob(`lru-${index}*`, `lru-${index}x`);
    }
    matchGlob(`lru-0*`, 'lru-0x');
    matchGlob('lru-new*', 'lru-newx');

    expect(getGlobRegexCacheSize()).toBe(GLOB_REGEX_CACHE_MAX_ENTRIES);
    expect(hasGlobRegexCacheEntry('lru-0*')).toBe(true);
    expect(hasGlobRegexCacheEntry('lru-1*')).toBe(false);
    expect(hasGlobRegexCacheEntry('lru-new*')).toBe(true);
  });

  /*
  Scenario: Matching a value against a glob pattern
  Given a glob pattern containing a wildcard
  When matchGlob is called for matching and non-matching values
  Then only values matching the pattern are accepted
  */
  it('should match values against glob patterns', () => {
    expect(matchGlob('users.*', 'users.created')).toBe(true);
    expect(matchGlob('users.*', 'orders.created')).toBe(false);
  });

  /*
  Scenario: Reusing cached glob patterns across repeated matches
  Given multiple glob patterns including regex metacharacters
  When matchGlob is called repeatedly for each pattern
  Then results remain stable and patterns do not interfere with each other
  */
  it('should reuse cached glob patterns without changing results', () => {
    expect(matchGlob('users.*', 'users.created')).toBe(true);
    expect(matchGlob('users.*', 'users.deleted')).toBe(true);
    expect(matchGlob('orders.*', 'users.created')).toBe(false);
    expect(matchGlob('a.b[0]?', 'a.b[0]?')).toBe(true);
  });
});
