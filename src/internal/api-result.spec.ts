/*
Scenario: Classifying action results and normalizing API errors
Given generated-client results and unexpected thrown values
When shared action-result helpers are called
Then success semantics and OASMockApiError metadata are consistent
*/

import { describe, expect, it } from 'vitest';
import { OASMockApiError } from '../errors';
import { captureError } from '../test-support/errors';
import {
  apiErrorFromResult,
  assertActionSuccess,
  assertNoApiError,
  isSuccessResponse,
  normalizeUnexpectedApiError,
} from './api-result';

describe('isSuccessResponse', () => {
  /*
  Scenario: Treating object responses without explicit failure as success
  Given data-only, success-true, and success-omitted object responses
  When isSuccessResponse is called
  Then returns true
  */
  it.each<[string, unknown]>([
    ['success true', { success: true }],
    ['success omitted', { data: 1 }],
    ['empty object', {}],
  ])('should accept %s', (_name, response) => {
    expect(isSuccessResponse(response)).toBe(true);
  });

  /*
  Scenario: Treating explicit failures and malformed responses as failure
  Given success-false objects and non-object responses
  When isSuccessResponse is called
  Then returns false
  */
  it.each<[string, unknown]>([
    ['success false', { success: false }],
    ['null', null],
    ['undefined', undefined],
    ['array', []],
    ['string', 'ok'],
    ['number', 1],
    ['boolean', true],
  ])('should reject %s', (_name, response) => {
    expect(isSuccessResponse(response)).toBe(false);
  });
});

describe('assertActionSuccess', () => {
  /*
  Scenario: Accepting successful action responses
  Given a success object response
  When assertActionSuccess is called
  Then it does not throw
  */
  it('should not throw for a successful response', () => {
    expect(() => assertActionSuccess({ success: true }, 'Failed')).not.toThrow();
  });

  /*
  Scenario: Rejecting failed or malformed action responses
  Given a success-false object, primitive, or undefined response
  When assertActionSuccess is called
  Then it throws OASMockApiError carrying the fallback message and raw response details
  */
  it.each<[string, unknown]>([
    ['success false', { success: false }],
    ['primitive', 'ok'],
    ['undefined', undefined],
  ])('should reject %s', (_name, response) => {
    const error = captureError<OASMockApiError>(() =>
      assertActionSuccess(response, 'Failed to act')
    );

    expect(error).toBeInstanceOf(OASMockApiError);
    expect(error).toMatchObject({ message: 'Failed to act', details: response });
  });
});

describe('apiErrorFromResult', () => {
  /*
  Scenario: Building an API error from a generated result
  Given a result with a server error, status, and response
  When apiErrorFromResult is called
  Then message, status, details, and cause come from the result
  */
  it('should map server error metadata', () => {
    const error = { error: 'bad request' };
    const apiError = apiErrorFromResult({ error, response: { status: 400 } }, 'Fallback message');

    expect(apiError).toBeInstanceOf(OASMockApiError);
    expect(apiError).toMatchObject({
      message: 'bad request',
      status: 400,
      details: error,
      cause: error,
    });
  });

  /*
  Scenario: Falling back when a result has no readable reason
  Given a result with an object error lacking message fields
  When apiErrorFromResult is called
  Then uses the fallback message
  */
  it('should use the fallback message when no reason is available', () => {
    const apiError = apiErrorFromResult({ error: {} }, 'Fallback message');
    expect(apiError.message).toBe('Fallback message');
  });
});

describe('assertNoApiError', () => {
  /*
  Scenario: Passing results without an error
  Given a result whose error is undefined
  When assertNoApiError is called
  Then it does not throw
  */
  it('should pass when no error is present', () => {
    expect(() => assertNoApiError({ error: undefined }, 'Fallback')).not.toThrow();
  });

  /*
  Scenario: Throwing for results with an error
  Given a result carrying an error and response status
  When assertNoApiError is called
  Then throws OASMockApiError with that metadata
  */
  it('should throw for a result with an error', () => {
    const error = captureError<OASMockApiError>(() =>
      assertNoApiError({ error: { error: 'boom' }, response: { status: 500 } }, 'Fallback')
    );

    expect(error).toBeInstanceOf(OASMockApiError);
    expect(error).toMatchObject({
      message: 'boom',
      status: 500,
      details: { error: 'boom' },
      cause: { error: 'boom' },
    });
  });
});

describe('normalizeUnexpectedApiError', () => {
  /*
  Scenario: Wrapping an unexpected client throw
  Given a SyntaxError with an attached status
  When normalizeUnexpectedApiError is called
  Then returns OASMockApiError carrying message, status, details, and cause
  */
  it('should wrap an unexpected throw with cause and status', () => {
    const cause = Object.assign(new SyntaxError('Unexpected token'), { status: 502 });
    const apiError = normalizeUnexpectedApiError(cause, 'Fallback');

    expect(apiError).toBeInstanceOf(OASMockApiError);
    expect(apiError).toMatchObject({
      message: 'Unexpected token',
      status: 502,
      details: cause,
      cause,
    });
  });

  /*
  Scenario: Preserving an existing OASMockApiError
  Given an OASMockApiError instance
  When normalizeUnexpectedApiError is called
  Then returns the same instance unchanged
  */
  it('should preserve an existing OASMockApiError', () => {
    const existing = new OASMockApiError({ message: 'existing' });
    expect(normalizeUnexpectedApiError(existing, 'Fallback')).toBe(existing);
  });

  /*
  Scenario: Extracting status from a response property
  Given a thrown object with a numeric response status
  When normalizeUnexpectedApiError is called
  Then the resulting API error carries that status
  */
  it('should extract a nested response status', () => {
    const cause = { message: 'transport', response: { status: 503 } };
    expect(normalizeUnexpectedApiError(cause, 'Fallback').status).toBe(503);
  });
});
