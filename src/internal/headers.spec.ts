/*
Scenario: Normalizing and validating header records
Given runtime header values
When header normalization helpers are called
Then valid values join arrays with ', ' and malformed shapes reject locally
*/

import { describe, expect, it } from 'vitest';
import { OASMockValidationError } from '../errors';
import { captureError } from '../test-support/errors';
import {
  assertHeaderRecord,
  normalizeHeaders,
  normalizeHeaderValue,
  normalizeRequiredHeaders,
} from './headers';

describe('normalizeHeaderValue', () => {
  /*
  Scenario: Normalizing string and string-array header values
  Given a single string or an array of strings
  When normalizeHeaderValue is called
  Then strings pass through and arrays join with ', '
  */
  it.each<[string, unknown, string]>([
    ['single string', 'value', 'value'],
    ['empty string', '', ''],
    ['string array', ['a', 'b'], 'a, b'],
    ['empty array', [], ''],
  ])('should normalize %s', (_name, value, expected) => {
    expect(normalizeHeaderValue('x-header', value)).toBe(expected);
  });

  /*
  Scenario: Rejecting malformed header values
  Given null, numbers, objects, and arrays with non-string entries
  When normalizeHeaderValue is called
  Then it throws OASMockValidationError
  */
  it.each<[string, unknown]>([
    ['null', null],
    ['number', 1],
    ['object', {}],
    ['mixed array', ['a', 2]],
    ['nested array', [['a']]],
  ])('should reject %s', (_name, value) => {
    const error = captureError<OASMockValidationError>(() =>
      normalizeHeaderValue('x-header', value)
    );

    expect(error).toBeInstanceOf(OASMockValidationError);
    expect(error.message).toBe(
      'Invalid header value for "x-header": expected a string or an array of strings'
    );
  });
});

describe('normalizeHeaders', () => {
  /*
  Scenario: Omitting undefined optional headers
  Given undefined
  When normalizeHeaders is called
  Then returns undefined
  */
  it('should return undefined for undefined headers', () => {
    expect(normalizeHeaders(undefined)).toBeUndefined();
  });

  /*
  Scenario: Rejecting malformed optional header records
  Given null, arrays, strings, and non-string values
  When normalizeHeaders is called
  Then throws OASMockValidationError instead of a raw TypeError
  */
  it.each<[string, unknown]>([
    ['null', null],
    ['array', []],
    ['string', 'headers'],
    ['non-string value', { x: 1 }],
    ['mixed array value', { x: ['ok', 2] }],
  ])('should reject %s', (_name, headers) => {
    expect(() => normalizeHeaders(headers)).toThrow(OASMockValidationError);
  });
});

describe('normalizeRequiredHeaders', () => {
  /*
  Scenario: Normalizing a required header record
  Given a record with string and array values
  When normalizeRequiredHeaders is called
  Then array values join with ', ' and key order is preserved
  */
  it('should normalize required header records', () => {
    const result = normalizeRequiredHeaders({ first: ['a', 'b'], second: 'c' });
    expect(result).toEqual({ first: 'a, b', second: 'c' });
    expect(Object.keys(result)).toEqual(['first', 'second']);
  });

  /*
  Scenario: Rejecting missing required headers
  Given undefined, null, or an array
  When normalizeRequiredHeaders is called
  Then throws OASMockValidationError
  */
  it.each<[string, unknown]>([
    ['undefined', undefined],
    ['null', null],
    ['array', []],
  ])('should reject %s', (_name, headers) => {
    expect(() => normalizeRequiredHeaders(headers)).toThrow(OASMockValidationError);
  });
});

describe('assertHeaderRecord', () => {
  /*
  Scenario: Accepting a record of valid header values
  Given a record with string and string-array values
  When assertHeaderRecord is called
  Then returns the original record
  */
  it('should accept valid header values', () => {
    const record = { x: 'a', y: ['b', 'c'] };
    expect(assertHeaderRecord(record)).toBe(record);
  });

  /*
  Scenario: Rejecting malformed header records
  Given null, an array, or a non-string value
  When assertHeaderRecord is called
  Then throws OASMockValidationError
  */
  it.each<[string, unknown]>([
    ['null', null],
    ['array', []],
    ['non-string value', { x: 1 }],
  ])('should reject %s', (_name, record) => {
    expect(() => assertHeaderRecord(record)).toThrow(OASMockValidationError);
  });
});
