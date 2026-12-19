/*
Scenario: Validating state write values before network requests
Given a state values map with plain values or operator objects
When validateStateValues is called
Then valid maps pass and non-object maps or malformed operators throw
*/

import { describe, expect, it } from 'vitest';
import { OASMockValidationError } from '../errors';
import type { TStateValues } from '../types';
import { validateStateValues } from './state-values';

describe('validateStateValues', () => {
  /*
  Scenario: Accepting plain state values and valid operators
  Given values containing scalars, null, arrays, plain objects, and valid operator objects
  When validateStateValues is called
  Then it completes without throwing
  */
  it('should accept plain values and valid operators', () => {
    expect(() =>
      validateStateValues({
        greeting: 'hello',
        obsolete: null,
        list: [1, 2],
        nested: { enabled: true },
        replaced: { value: { a: 1 } },
        counter: { increment: 1 },
        appended: { append: ['a'] },
        merged: { merge: { a: 1 } },
      })
    ).not.toThrow();
  });

  /*
  Scenario: Rejecting non-object state value maps
  Given null, an array, or a primitive instead of a state map
  When validateStateValues is called
  Then it throws an OASMockValidationError
  */
  it.each<[string, unknown]>([
    ['null', null],
    ['array', []],
    ['string', 'state'],
    ['number', 1],
  ])('should reject a %s state map', (_label, values) => {
    expect(() => validateStateValues(values as TStateValues)).toThrow(OASMockValidationError);
    expect(() => validateStateValues(values as TStateValues)).toThrow(
      'Invalid state values: expected a non-null object'
    );
  });

  /*
  Scenario: Rejecting undefined state entries
  Given a state map with an undefined entry value
  When validateStateValues is called
  Then it throws a key-specific OASMockValidationError
  */
  it('should reject an undefined entry value', () => {
    const values = { count: undefined } as unknown as TStateValues;

    expect(() => validateStateValues(values)).toThrow(OASMockValidationError);
    expect(() => validateStateValues(values)).toThrow(
      'Invalid state value for "count": value must not be undefined'
    );
  });

  /*
  Scenario: Rejecting malformed operator objects
  Given operator objects with invalid increment, append, merge, or value members
  When validateStateValues is called
  Then it throws a key-specific OASMockValidationError
  */
  it.each<[string, TStateValues, string]>([
    [
      'non-numeric increment',
      { count: { increment: '1' as unknown as number } },
      'Invalid state value for "count": increment must be a finite number',
    ],
    [
      'non-finite increment',
      { count: { increment: Number.POSITIVE_INFINITY } },
      'Invalid state value for "count": increment must be a finite number',
    ],
    [
      'non-array append',
      { items: { append: 'x' as unknown as unknown[] } },
      'Invalid state value for "items": append must be an array',
    ],
    [
      'null merge',
      { config: { merge: null as unknown as Record<string, unknown> } },
      'Invalid state value for "config": merge must be a non-null plain object',
    ],
    [
      'array merge',
      { config: { merge: [] as unknown as Record<string, unknown> } },
      'Invalid state value for "config": merge must be a non-null plain object',
    ],
    [
      'non-plain merge',
      { config: { merge: new Date() as unknown as Record<string, unknown> } },
      'Invalid state value for "config": merge must be a non-null plain object',
    ],
    [
      'undefined operator value',
      { current: { value: undefined } },
      'Invalid state value for "current": value must not be undefined',
    ],
  ])('should reject %s', (_label, values, message) => {
    expect(() => validateStateValues(values)).toThrow(OASMockValidationError);
    expect(() => validateStateValues(values)).toThrow(message);
  });
});
