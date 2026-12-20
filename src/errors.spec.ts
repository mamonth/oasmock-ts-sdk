/*
Scenario: Constructing typed SDK errors
Given error metadata and legacy positional arguments
When OASMockApiError or OASMockValidationError is constructed
Then names, messages, and metadata are preserved by both signatures
*/

import { describe, expect, it } from 'vitest';
import { OASMockApiError, OASMockValidationError } from './errors';
import { captureError } from './test-support/errors';

function malformedOptionCases(errorName: string): Array<[string, unknown, RegExp]> {
  const nonObject = new RegExp(`${errorName} options must be a non-null object`);
  const invalidMessage = new RegExp(`${errorName} options\\.message must be a non-empty string`);

  return [
    ['null', null, nonObject],
    ['array', [], nonObject],
    ['number', 123, nonObject],
    ['empty object', {}, invalidMessage],
    ['empty message', { message: '' }, invalidMessage],
    ['whitespace message', { message: '   ' }, invalidMessage],
    ['numeric message', { message: 123 }, invalidMessage],
  ];
}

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
    expect(error.message).toBe('Failed request');
    expect(error.status).toBe(503);
    expect(error.details).toBe(details);
    expect(error.cause).toBe(cause);
    expect(error.exampleId).toBe('ex-1');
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

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('OASMockApiError');
    expect(error.message).toBe('Failed request');
    expect(error.status).toBe(503);
    expect(error.details).toBe(details);
    expect(error.cause).toBe(cause);
    expect(error.exampleId).toBe('ex-1');
  });

  /*
  Scenario: Rejecting malformed options deterministically
  Given null, array, non-object, or missing/invalid message options
  When OASMockApiError is constructed
  Then a TypeError with a clear message is thrown
  */
  it.each(
    malformedOptionCases('OASMockApiError')
  )('should reject %s options', (_name, options, expectedMessage) => {
    const error = captureError(() => new OASMockApiError(options as never));

    expect(error).toBeInstanceOf(TypeError);
    expect((error as Error).message).toMatch(expectedMessage);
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
    expect(error.message).toBe('Invalid input');
    expect(error.cause).toBe(cause);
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

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('OASMockValidationError');
    expect(error.message).toBe('Invalid input');
    expect(error.cause).toBe(cause);
  });

  /*
  Scenario: Rejecting malformed options deterministically
  Given null, array, non-object, or missing/invalid message options
  When OASMockValidationError is constructed
  Then a TypeError with a clear message is thrown
  */
  it.each(
    malformedOptionCases('OASMockValidationError')
  )('should reject %s options', (_name, options, expectedMessage) => {
    const error = captureError(() => new OASMockValidationError(options as never));

    expect(error).toBeInstanceOf(TypeError);
    expect((error as Error).message).toMatch(expectedMessage);
  });
});
