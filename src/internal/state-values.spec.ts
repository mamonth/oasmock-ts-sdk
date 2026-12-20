/*
Scenario: Validating state write values before network requests
Given a state values map with plain values or operator objects
When validateStateValues is called
Then valid maps pass and non-object maps or malformed operators throw
*/

import { describe, expect, it } from 'vitest';
import { OASMockValidationError } from '../errors';
import { captureError } from '../test-support/errors';
import type { TStateValues } from '../types';
import { validateStateValues } from './state-values';

const INCREMENT_DETAIL = 'increment must be a finite number or numeric string';
const APPEND_DETAIL = 'append must be an array';
const MERGE_DETAIL = 'merge must be a non-null plain object';
const VALUE_UNDEFINED_DETAIL = 'value must not be undefined';
const JSON_SERIALIZABLE_DETAIL = 'value must be JSON-serializable';
const CIRCULAR_DETAIL = 'value must not contain circular references';

function stateValueError(key: string, detail: string): string {
  return `Invalid state value for "${key}": ${detail}`;
}

function expectStateValidationError(fn: () => unknown, message: string): void {
  const error = captureError<OASMockValidationError>(fn);

  expect(error).toBeInstanceOf(OASMockValidationError);
  expect(error.message).toBe(message);
}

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
    expectStateValidationError(
      () => validateStateValues(values as TStateValues),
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

    expectStateValidationError(
      () => validateStateValues(values),
      stateValueError('count', VALUE_UNDEFINED_DETAIL)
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
      'whitespace-padded string increment',
      { count: { increment: ' 2 ' } },
      stateValueError('count', INCREMENT_DETAIL),
    ],
    [
      'empty string increment',
      { count: { increment: '' } },
      stateValueError('count', INCREMENT_DETAIL),
    ],
    [
      'non-numeric string increment',
      { count: { increment: '2px' } },
      stateValueError('count', INCREMENT_DETAIL),
    ],
    [
      'null increment',
      { count: { increment: null as unknown as number } },
      stateValueError('count', INCREMENT_DETAIL),
    ],
    [
      'boolean increment',
      { count: { increment: true as unknown as number } },
      stateValueError('count', INCREMENT_DETAIL),
    ],
    [
      'non-finite increment',
      { count: { increment: Number.POSITIVE_INFINITY } },
      stateValueError('count', INCREMENT_DETAIL),
    ],
    [
      'non-array append',
      { items: { append: 'x' as unknown as unknown[] } },
      stateValueError('items', APPEND_DETAIL),
    ],
    [
      'null merge',
      { config: { merge: null as unknown as Record<string, unknown> } },
      stateValueError('config', MERGE_DETAIL),
    ],
    [
      'array merge',
      { config: { merge: [] as unknown as Record<string, unknown> } },
      stateValueError('config', MERGE_DETAIL),
    ],
    [
      'non-plain merge',
      { config: { merge: new Date() as unknown as Record<string, unknown> } },
      stateValueError('config', MERGE_DETAIL),
    ],
    [
      'undefined operator value',
      { current: { value: undefined } },
      stateValueError('current', VALUE_UNDEFINED_DETAIL),
    ],
  ])('should reject %s', (_label, values, message) => {
    expectStateValidationError(() => validateStateValues(values), message);
  });
});

describe('validateStateValues (strict input contract)', () => {
  /*
  Scenario: Rejecting an empty state write map
  Given an empty values object
  When validateStateValues is called
  Then it throws OASMockValidationError because the server requires at least one value
  */
  it('should reject an empty values map', () => {
    expectStateValidationError(
      () => validateStateValues({}),
      'Invalid state values: at least one entry is required'
    );
  });

  /*
  Scenario: Accepting mixed operators, ignored payloads, and extra keys
  Given operator objects with co-present keys, invalid non-winning payloads, or extra keys
  When validateStateValues is called
  Then valid server-compatible operator forms pass validation
  */
  it.each<[string, TStateValues]>([
    ['increment with append', { x: { increment: 1, append: [9] } }],
    ['increment with invalid append', { x: { increment: 1, append: 'nope' as unknown as [] } }],
    ['value with invalid increment', { x: { value: 4, increment: 'nope' } }],
    [
      'increment with invalid merge and append',
      { x: { increment: '2', append: 'x', merge: null } },
    ],
    ['value with extra key', { x: { value: 1, extra: true } }],
    ['merge with extra key', { x: { merge: { a: 1 }, extra: true } }],
    ['explicit null value', { x: { value: null } }],
    ['numeric string increment', { x: { increment: '2.5' } }],
    ['exponent numeric string increment', { x: { increment: '1e3' } }],
  ])('should accept %s', (_name, values) => {
    expect(() => validateStateValues(values)).not.toThrow();
  });

  /*
  Scenario: Validating only the winning operator payload
  Given operator objects with multiple co-present keys
  When validateStateValues is called
  Then only the highest-precedence operator (append < merge < increment < value) is validated
  */
  it.each<[string, TStateValues, string]>([
    [
      'append loses to invalid merge',
      { x: { append: [], merge: null } },
      stateValueError('x', MERGE_DETAIL),
    ],
    [
      'append loses to invalid increment',
      { x: { append: [], increment: ' 2 ' } },
      stateValueError('x', INCREMENT_DETAIL),
    ],
    [
      'merge loses to invalid increment',
      { x: { merge: { a: 1 }, increment: 'nope' } },
      stateValueError('x', INCREMENT_DETAIL),
    ],
    [
      'increment loses to undefined value',
      { x: { increment: 1, value: undefined } },
      stateValueError('x', VALUE_UNDEFINED_DETAIL),
    ],
    [
      'append loses to non-JSON value',
      { x: { append: [], value: () => {} } },
      stateValueError('x', JSON_SERIALIZABLE_DETAIL),
    ],
  ])('should reject when %s', (_name, values, message) => {
    expectStateValidationError(() => validateStateValues(values), message);
  });

  /*
  Scenario: Rejecting non-JSON-serializable state values
  Given values containing undefined, non-finite numbers, functions, symbols, bigints, or Dates
  When validateStateValues is called
  Then it throws OASMockValidationError locally
  */
  it.each<[string, unknown]>([
    ['undefined in array', { list: [1, undefined] }],
    ['undefined in object', { obj: { a: undefined } }],
    ['NaN nested value', { n: { a: Number.NaN } }],
    ['infinite nested value', { n: [Number.POSITIVE_INFINITY] }],
    ['function value', { fn: () => {} }],
    ['symbol value', { sym: Symbol('s') }],
    ['bigint value', { big: 1n }],
    ['Date value', { date: new Date() }],
    ['operator value with function', { wrapped: { value: () => {} } }],
    ['append with undefined', { items: { append: [undefined] } }],
  ])('should reject %s', (_name, values) => {
    const stateValues = values as TStateValues;
    const [key = ''] = Object.keys(stateValues);

    expectStateValidationError(
      () => validateStateValues(stateValues),
      stateValueError(key, JSON_SERIALIZABLE_DETAIL)
    );
  });

  /*
  Scenario: Rejecting circular state values
  Given a plain object state value referencing itself
  When validateStateValues is called
  Then it throws OASMockValidationError about circular references
  */
  it('should reject circular state values', () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;

    expectStateValidationError(
      () => validateStateValues({ circular }),
      stateValueError('circular', CIRCULAR_DETAIL)
    );
  });
});
