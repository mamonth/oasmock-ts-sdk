/*
Scenario: Checking runtime record and string guards
Given arbitrary runtime values
When isRecord, isPlainObject, assertRecord, or assertRequiredString are called
Then membership and validation errors follow the shared local-validation contract
*/

import { describe, expect, it } from 'vitest';
import { OASMockValidationError } from '../errors';
import { captureError } from '../test-support/errors';
import {
  assertKnownKeys,
  assertRecord,
  assertRequiredString,
  isPlainObject,
  isRecord,
} from './guards';

describe('isRecord', () => {
  /*
  Scenario: Accepting non-null non-array objects as records
  Given a plain object, a null-prototype object, or a class instance
  When isRecord is called
  Then returns true
  */
  it.each<[string, unknown]>([
    ['plain object', { a: 1 }],
    ['null-prototype object', Object.create(null)],
    ['class instance', new Date()],
  ])('should accept a %s', (_name, value) => {
    expect(isRecord(value)).toBe(true);
  });

  /*
  Scenario: Rejecting primitives, null, and arrays as records
  Given null, undefined, primitives, and arrays
  When isRecord is called
  Then returns false
  */
  it.each<[string, unknown]>([
    ['null', null],
    ['undefined', undefined],
    ['string', 'x'],
    ['number', 1],
    ['boolean', true],
    ['array', []],
  ])('should reject %s', (_name, value) => {
    expect(isRecord(value)).toBe(false);
  });
});

describe('isPlainObject', () => {
  /*
  Scenario: Distinguishing plain objects from class instances
  Given plain objects, a null-prototype object, a Date, an array, and null
  When isPlainObject is called
  Then only plain and null-prototype objects return true
  */
  it.each<[string, unknown, boolean]>([
    ['plain object', { a: 1 }, true],
    ['null-prototype object', Object.create(null), true],
    ['Date instance', new Date(), false],
    ['array', [], false],
    ['null', null, false],
  ])('should classify %s correctly', (_name, value, expected) => {
    expect(isPlainObject(value)).toBe(expected);
  });
});

describe('assertRecord', () => {
  /*
  Scenario: Returning valid records unchanged
  Given a non-null object record
  When assertRecord is called
  Then the original record is returned
  */
  it('should return a valid record', () => {
    const value = { a: 1 };
    expect(assertRecord(value, 'Options')).toBe(value);
  });

  /*
  Scenario: Rejecting malformed records
  Given null, undefined, primitives, or arrays
  When assertRecord is called
  Then it throws OASMockValidationError instead of a raw TypeError
  */
  it.each<[string, unknown]>([
    ['null', null],
    ['undefined', undefined],
    ['string', 'x'],
    ['number', 1],
    ['array', []],
  ])('should reject %s', (_name, value) => {
    const error = captureError<OASMockValidationError>(() => assertRecord(value, 'Options'));

    expect(error).toBeInstanceOf(OASMockValidationError);
    expect(error.message).toBe('Options must be a non-null object');
  });
});

describe('assertRequiredString', () => {
  /*
  Scenario: Returning non-empty strings
  Given a non-empty string
  When assertRequiredString is called
  Then returns the string
  */
  it('should return a non-empty string', () => {
    expect(assertRequiredString('value', 'Value is required')).toBe('value');
  });

  /*
  Scenario: Rejecting non-strings and empty or whitespace strings
  Given null, numbers, objects, empty strings, and whitespace strings
  When assertRequiredString is called
  Then throws OASMockValidationError with the supplied message
  */
  it.each<[string, unknown]>([
    ['null', null],
    ['number', 1],
    ['object', {}],
    ['array', []],
    ['empty string', ''],
    ['whitespace string', '   '],
  ])('should reject %s', (_name, value) => {
    const error = captureError<OASMockValidationError>(() =>
      assertRequiredString(value, 'Value is required')
    );

    expect(error).toBeInstanceOf(OASMockValidationError);
    expect(error.message).toBe('Value is required');
  });
});

describe('assertKnownKeys', () => {
  /*
  Scenario: Accepting records with only allowed keys
  Given a record whose own enumerable keys are all allowed
  When assertKnownKeys is called
  Then it does not throw
  */
  it('should accept allowed keys', () => {
    expect(() => assertKnownKeys({ allowed: 1 }, ['allowed'], 'test option')).not.toThrow();
  });

  /*
  Scenario: Rejecting unknown and undefined-valued keys
  Given a record with an unknown own key, optionally mapped to undefined
  When assertKnownKeys is called
  Then OASMockValidationError names the key and allowed keys
  */
  it.each<[string, Record<string, unknown>]>([
    ['unknown key', { allowed: 1, typo: true }],
    ['unknown key with undefined value', { allowed: 1, typo: undefined }],
  ])('should reject %s', (_name, record) => {
    const error = captureError<OASMockValidationError>(() =>
      assertKnownKeys(record, ['allowed', 'other'], 'test option')
    );

    expect(error).toBeInstanceOf(OASMockValidationError);
    expect(error.message).toBe('Unknown test option: "typo". Allowed keys: allowed, other');
  });
});
