/*
Scenario: Building runtime-expression condition keys
Given supported condition types and invalid input
When toConditionKey is called
Then matching runtime-expression keys are built and invalid types throw
*/

import { describe, expect, it } from 'vitest';
import { VALID_CONDITION_TYPES } from '../constants';
import { OASMockValidationError } from '../errors';
import { captureError } from '../test-support/errors';
import { toConditionKey } from './condition-key';

describe('toConditionKey', () => {
  /*
  Scenario: Building condition keys for every supported type
  Given a supported condition type and field value
  When toConditionKey is called
  Then returns the matching runtime-expression key
  */
  it.each([
    ['path', 'userId', '{$request.path.userId}'],
    ['query', 'id', '{$request.query.id}'],
    ['header', 'authorization', '{$request.header.authorization}'],
    ['cookie', 'session', '{$request.cookie.session}'],
    ['body', 'field', '{$request.body.field}'],
    ['state', 'counter', '{$state.counter}'],
    ['env', 'API_KEY', '{$env.API_KEY}'],
    ['event', 'name', '{$event.name}'],
    ['connection', 'id', '{$connection.id}'],
    ['message', 'field', '{$message.field}'],
    ['channel', 'address', '{$channel.address}'],
  ])('should build %s condition key', (type, value, expected) => {
    expect(toConditionKey(type, value)).toBe(expected);
  });

  /*
  Scenario: Handling invalid condition types
  Given an unsupported condition type and value
  When toConditionKey is called
  Then throws an error listing the supported types
  */
  it('should throw for an invalid condition type', () => {
    const error = captureError<OASMockValidationError>(() => toConditionKey('invalid', 'value'));

    expect(error).toBeInstanceOf(OASMockValidationError);
    expect(error.message).toBe(
      `Invalid condition type: invalid. Must be one of: ${VALID_CONDITION_TYPES.join(', ')}`
    );
  });

  /*
  Scenario: Handling condition types case-insensitively
  Given an uppercase or mixed-case condition type and value
  When toConditionKey is called
  Then returns the normalized runtime-expression key
  */
  it.each([
    ['QUERY', 'id', '{$request.query.id}'],
    ['Event', 'data', '{$event.data}'],
  ])('should normalize %s condition types case-insensitively', (type, value, expected) => {
    expect(toConditionKey(type, value)).toBe(expected);
  });
});

describe('toConditionKey invalid inputs', () => {
  /*
  Scenario: Rejecting non-string and empty condition types
  Given null, numbers, objects, arrays, empty, or whitespace condition types
  When toConditionKey is called
  Then throws OASMockValidationError instead of a raw TypeError
  */
  it.each<[string, unknown]>([
    ['null', null],
    ['undefined', undefined],
    ['number', 1],
    ['object', {}],
    ['array', []],
    ['empty string', ''],
    ['whitespace', '   '],
  ])('should reject %s condition type', (_name, type) => {
    expect(() => toConditionKey(type as string, 'field')).toThrow(OASMockValidationError);
  });

  /*
  Scenario: Rejecting non-string, empty, or delimiter-bearing condition values
  Given null, numbers, empty strings, and values containing braces or template delimiters
  When toConditionKey is called
  Then throws OASMockValidationError
  */
  it.each<[string, unknown]>([
    ['null', null],
    ['number', 1],
    ['object', {}],
    ['empty string', ''],
    ['whitespace', '   '],
    ['closing brace', 'field}'],
    ['opening brace', 'field{'],
    ['template delimiter', '{$request.query.id}'],
  ])('should reject %s condition value', (_name, value) => {
    expect(() => toConditionKey('query', value as string)).toThrow(OASMockValidationError);
  });
});
