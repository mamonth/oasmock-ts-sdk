import { describe, expect, it } from 'vitest';
import { OASMockValidationError } from '../../errors';
import { captureError } from '../../test-support/errors';
import type { IStreamFilters } from '../../types';
import { STREAM_ENVELOPE_TYPES } from './envelope-metadata';
import { normalizeStreamFilters, parseStreamFilters } from './filter-normalize';

function parseValidationError(filters: unknown): OASMockValidationError {
  const error = captureError(() => parseStreamFilters(filters));
  expect(error).toBeInstanceOf(OASMockValidationError);
  return error as OASMockValidationError;
}

describe('stream filter parsing and validation', () => {
  /*
  Scenario: Normalizing scalar filters and field maps
  Given a raw filter object with scalar values and body/query field maps
  When parseStreamFilters is called
  Then every defined filter is converted into array or field-map form
  */
  it('should normalize scalar filters and field maps', () => {
    const normalized = parseStreamFilters({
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
  Given a raw filter object with an empty event name
  When parseStreamFilters is called
  Then the empty event name is normalized to the wildcard
  */
  it('should normalize an empty event selector to wildcard', () => {
    const normalized = parseStreamFilters({ events: ['', 'user.created'] });

    expect(normalized).toEqual({ events: ['*', 'user.created'] });
  });

  /*
  Scenario: Dropping undefined and empty filter fields
  Given a raw filter object with empty arrays and empty field maps
  When parseStreamFilters is called
  Then omitted fields are not present in the normalized result
  */
  it('should omit empty filters', () => {
    const normalized = parseStreamFilters({
      events: [],
      bodyFields: { kind: [] },
      queryFields: {},
    });

    expect(normalized).toEqual({});
  });

  /*
  Scenario: Rejecting an unknown protocol in raw filter input
  Given raw scalar and array protocol filters containing an unknown protocol
  When parseStreamFilters is called
  Then each input is rejected with the protocol validation message
  */
  it.each([
    ['scalar protocol', { protocols: 'ftp' }],
    ['array protocol', { protocols: ['http', 'ftp'] }],
  ])('should reject an invalid %s filter', (_name, filters) => {
    const error = parseValidationError(filters);

    expect(error.message).toContain('Invalid protocol filter: ftp');
  });

  /*
  Scenario: Rejecting a non-integer response code filter
  Given raw response code input containing a fractional status code
  When parseStreamFilters is called
  Then the response code is rejected with a validation error
  */
  it('should reject invalid response code filters', () => {
    const error = parseValidationError({ responseCodes: [200.5] });

    expect(error.message).toContain('Invalid responseCode filter: 200.5');
  });

  /*
  Scenario: Normalizing plural filters and field maps like the server parser
  Given a raw filter object with padded plural values, blank entries, and raw events
  When parseStreamFilters is called
  Then plural and field-map values are trimmed, blanks are dropped, channels drop only blanks,
  and events keep raw values with an empty event mapped to wildcard
  */
  it('should trim plural filters and field values while preserving event and channel raw values', () => {
    const normalized = parseStreamFilters({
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
  When parseStreamFilters is called
  Then each input throws the object-shape validation message
  */
  it.each([
    ['null', null],
    ['undefined', undefined],
    ['string', 'request'],
    ['array', []],
  ])('should reject %s filter input', (_name, value) => {
    const error = parseValidationError(value);

    expect(error.message).toContain('Stream filters must be an object');
  });

  /*
  Scenario: Rejecting structurally invalid raw filter fields
  Given raw filter objects whose fields have non-string or non-object shapes
  When parseStreamFilters is called
  Then each input throws OASMockValidationError with the field-specific message
  */
  it.each<[string, unknown, string]>([
    ['non-scalar types', { types: 123 }, 'Invalid types filter: expected a string or string array'],
    [
      'non-string type entry',
      { types: ['request', 1] },
      'Invalid types filter: expected string entries',
    ],
    [
      'non-number response code entry',
      { responseCodes: [200, '500'] },
      'Invalid responseCodes filter: expected number entries',
    ],
    [
      'array bodyFields',
      { bodyFields: [] },
      'Invalid bodyFields filter: expected an object of string or string array values',
    ],
    [
      'non-string queryFields value',
      { queryFields: { page: 1 } },
      'Invalid queryFields filter: expected string or string array values',
    ],
    [
      'object methods',
      { methods: {} },
      'Invalid methods filter: expected a string or string array',
    ],
    [
      'non-string channel entry',
      { channels: [1] },
      'Invalid channels filter: expected string entries',
    ],
  ])('should reject %s with a validation error', (_name, filters, expectedMessage) => {
    const error = parseValidationError(filters);

    expect(error.message).toContain(expectedMessage);
  });

  /*
  Scenario: Rejecting invalid raw response-code and field-map shapes
  Given raw non-array response codes or invalid field-map values
  When parseStreamFilters is called
  Then each shape is rejected before connecting
  */
  it.each<[string, unknown, string]>([
    [
      'non-array responseCodes',
      { responseCodes: '200' },
      'Invalid responseCodes filter: expected a number or number array',
    ],
    [
      'array queryFields',
      { queryFields: [] },
      'Invalid queryFields filter: expected an object of string or string array values',
    ],
    [
      'non-string queryFields entry',
      { queryFields: { page: [1] } },
      'Invalid queryFields filter: expected string or string array values',
    ],
  ])('should reject %s with a validation error', (_name, filters, expectedMessage) => {
    const error = parseValidationError(filters);

    expect(error.message).toContain(expectedMessage);
  });

  /*
  Scenario: Accepting raw scalar and string-array field-map values
  Given body and query field maps using scalar and array string values
  When parseStreamFilters is called
  Then the normalized filter maps contain trimmed string arrays
  */
  it('should accept string and string-array field-map values', () => {
    const normalized = parseStreamFilters({
      bodyFields: { kind: 'checkout' },
      queryFields: { page: ['1', '2'] },
    });

    expect(normalized).toEqual({
      bodyFields: { kind: ['checkout'] },
      queryFields: { page: ['1', '2'] },
    });
  });

  /*
  Scenario: Rejecting unknown stream filter keys
  Given raw filter objects with unknown or misspelled keys, including an explicit undefined value
  When parseStreamFilters is called
  Then each unknown key is rejected with a validation error naming the key
  */
  it.each<[string, unknown, string]>([
    ['typo type key', { type: 'request' }, 'type'],
    ['unknown key with undefined value', { foo: undefined }, 'foo'],
    ['unknown key alongside a valid key', { types: 'request', typo: true }, 'typo'],
  ])('should reject an unknown filter key for %s', (_name, filters, unknownKey) => {
    const error = parseValidationError(filters);

    expect(error.message).toContain(`Unknown stream filter: ${unknownKey}.`);
  });

  /*
  Scenario: Omitting known stream filter keys set to undefined
  Given a raw filter object with an explicit undefined known key and a defined known key
  When parseStreamFilters is called
  Then the undefined known key is omitted and the defined key is normalized
  */
  it('should omit known filter keys with undefined values', () => {
    const normalized = parseStreamFilters({ types: undefined, events: 'user.created' });

    expect(normalized).toEqual({ events: ['user.created'] });
  });

  /*
  Scenario: Rejecting empty normalized type filters
  Given a supplied types filter that yields no entries after trimming
  When parseStreamFilters is called
  Then it throws OASMockValidationError instead of becoming unfiltered
  */
  it.each<[string, unknown]>([
    ['empty array', []],
    ['blank strings', ['', '   ']],
    ['scalar empty', ''],
  ])('should reject %s types input', (_name, types) => {
    const error = parseValidationError({ types });

    expect(error.message).toContain('Invalid types filter: expected at least one non-empty type');
  });

  /*
  Scenario: Rejecting type filters with unknown base types or malformed syntax
  Given types filters with a misspelled base type or empty dot segments
  When parseStreamFilters is called
  Then each input throws OASMockValidationError
  */
  it.each([
    ['requst', 'Base type must be one of'],
    ['requst.accepted', 'Base type must be one of'],
    ['.request', 'Expected non-empty dot-separated type segments'],
    ['request.', 'Expected non-empty dot-separated type segments'],
    ['request..accepted', 'Expected non-empty dot-separated type segments'],
  ])('should reject malformed or unknown type token %j', (token, expectedReason) => {
    const error = parseValidationError({ types: [token] });

    expect(error.message).toContain(`Invalid types filter: ${token}.`);
    expect(error.message).toContain(expectedReason);
  });

  /*
  Scenario: Accepting known types, wildcard patterns, and type.action tokens
  Given types filters with known envelope types, wildcard globs, and dotted action patterns
  When parseStreamFilters is called
  Then the normalized types preserve every valid entry
  */
  it('should accept known types, wildcards, and type.action tokens', () => {
    const types = [
      ...STREAM_ENVELOPE_TYPES,
      '*',
      'request.*',
      'request.other',
      'consumer.connected',
    ];

    expect(parseStreamFilters({ types })).toEqual({ types });
  });

  /*
  Scenario: Normalizing typed filter input through the compatibility wrapper
  Given a typed filter object with scalar values
  When normalizeStreamFilters is called
  Then it produces the same normalized result as parseStreamFilters
  */
  it('should normalize typed filter input through the wrapper', () => {
    expect(normalizeStreamFilters({ methods: 'GET', protocols: 'http' })).toEqual({
      methods: ['GET'],
      protocols: ['http'],
    });
  });
});
