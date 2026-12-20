/*
Scenario: Constructing typed SDK errors
Given error metadata and legacy positional arguments
When OASMockApiError or OASMockValidationError is constructed
Then names, messages, and metadata are preserved by both signatures
*/

import { describe, expect, it } from 'vitest';
import { OASMockApiError, OASMockValidationError } from './errors';

describe('OASMockApiError', () => {
  /*
  Scenario: Constructing from an options object
  Given message, status, details, cause, and exampleId options
  When OASMockApiError is constructed
  Then the error exposes every metadata field
  */
  it('should construct from an options object', () => {
    const cause = new Error('network');
    const details = { error: 'offline' };
    const error = new OASMockApiError({
      message: 'Failed request',
      status: 503,
      details,
      cause,
      exampleId: 'ex-1',
    });

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('OASMockApiError');
    expect(error).toMatchObject({
      message: 'Failed request',
      status: 503,
      details,
      cause,
      exampleId: 'ex-1',
    });
  });

  /*
  Scenario: Constructing with the deprecated positional signature
  Given positional message, status, details, cause, and exampleId arguments
  When OASMockApiError is constructed
  Then the metadata remains backward compatible
  */
  it('should preserve the deprecated positional signature', () => {
    const cause = new Error('network');
    const details = { error: 'offline' };
    const error = new OASMockApiError('Failed request', 503, details, cause, 'ex-1');

    expect(error.name).toBe('OASMockApiError');
    expect(error).toMatchObject({
      message: 'Failed request',
      status: 503,
      details,
      cause,
      exampleId: 'ex-1',
    });
  });

  /*
  Scenario: Rejecting malformed options deterministically
  Given null, array, non-object, or missing/invalid message options
  When OASMockApiError is constructed
  Then a TypeError with a clear message is thrown before Error initialization
  */
  it.each<[string, unknown, RegExp]>([
    ['null', null, /OASMockApiError options must be a non-null object/],
    ['array', [], /OASMockApiError options must be a non-null object/],
    ['number', 123, /OASMockApiError options must be a non-null object/],
    ['empty object', {}, /OASMockApiError options\.message must be a non-empty string/],
    [
      'empty message',
      { message: '' },
      /OASMockApiError options\.message must be a non-empty string/,
    ],
    [
      'whitespace message',
      { message: '   ' },
      /OASMockApiError options\.message must be a non-empty string/,
    ],
    [
      'numeric message',
      { message: 123 },
      /OASMockApiError options\.message must be a non-empty string/,
    ],
  ])('should reject %s options', (_name, options, expectedMessage) => {
    expect(() => new OASMockApiError(options as never)).toThrow(TypeError);
    expect(() => new OASMockApiError(options as never)).toThrow(expectedMessage);
  });
});

describe('OASMockValidationError', () => {
  /*
  Scenario: Constructing from an options object
  Given message and cause options
  When OASMockValidationError is constructed
  Then the error exposes the message and cause
  */
  it('should construct from an options object', () => {
    const cause = new TypeError('bad input');
    const error = new OASMockValidationError({ message: 'Invalid input', cause });

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('OASMockValidationError');
    expect(error).toMatchObject({ message: 'Invalid input', cause });
  });

  /*
  Scenario: Constructing with the deprecated positional signature
  Given positional message and cause arguments
  When OASMockValidationError is constructed
  Then the message and cause remain backward compatible
  */
  it('should preserve the deprecated positional signature', () => {
    const cause = new TypeError('bad input');
    const error = new OASMockValidationError('Invalid input', cause);

    expect(error.name).toBe('OASMockValidationError');
    expect(error).toMatchObject({ message: 'Invalid input', cause });
  });

  /*
  Scenario: Rejecting malformed options deterministically
  Given null, array, non-object, or missing/invalid message options
  When OASMockValidationError is constructed
  Then a TypeError with a clear message is thrown before Error initialization
  */
  it.each<[string, unknown, RegExp]>([
    ['null', null, /OASMockValidationError options must be a non-null object/],
    ['array', [], /OASMockValidationError options must be a non-null object/],
    ['number', 123, /OASMockValidationError options must be a non-null object/],
    ['empty object', {}, /OASMockValidationError options\.message must be a non-empty string/],
    [
      'empty message',
      { message: '' },
      /OASMockValidationError options\.message must be a non-empty string/,
    ],
    [
      'whitespace message',
      { message: '   ' },
      /OASMockValidationError options\.message must be a non-empty string/,
    ],
    [
      'numeric message',
      { message: 123 },
      /OASMockValidationError options\.message must be a non-empty string/,
    ],
  ])('should reject %s options', (_name, options, expectedMessage) => {
    expect(() => new OASMockValidationError(options as never)).toThrow(TypeError);
    expect(() => new OASMockValidationError(options as never)).toThrow(expectedMessage);
  });
});
