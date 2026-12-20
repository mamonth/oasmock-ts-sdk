/*
Scenario: Validating SDK request and response inputs locally
Given valid and malformed runtime values
When validation functions run
Then valid shapes pass and malformed inputs reject with OASMockValidationError
*/

import { describe, expect, it } from 'vitest';
import { HTTP_METHODS, MAX_RESPONSE_CODE, MIN_RESPONSE_CODE, VALID_PROTOCOLS } from '../constants';
import { OASMockValidationError } from '../errors';
import { captureError } from '../test-support/errors';
import type { IResponseData } from '../types';
import {
  validateAsyncProtocol,
  validateAsyncResponseCode,
  validateConditionValue,
  validateConditionValues,
  validateRequestConditions,
  validateRequestMethod,
  validateRequestPath,
  validateResponseData,
  validateSyncResponseCode,
} from './validation';

describe('validateRequestPath', () => {
  /*
  Scenario: Accepting a non-empty request path
  Given a string path with content
  When validateRequestPath is called
  Then the path is returned unchanged
  */
  it('should return a non-empty path', () => {
    expect(validateRequestPath('/orders')).toBe('/orders');
  });

  /*
  Scenario: Rejecting empty, whitespace, or non-string paths
  Given empty, whitespace, null, or numeric paths
  When validateRequestPath is called
  Then OASMockValidationError is thrown with the label
  */
  it.each<[string, unknown]>([
    ['empty', ''],
    ['whitespace', '   '],
    ['null', null],
    ['number', 1],
  ])('should reject %s path', (_name, path) => {
    const failure = captureError(() => validateRequestPath(path, 'Custom path'));

    expect(failure).toBeInstanceOf(OASMockValidationError);
    expect((failure as Error).message).toBe('Custom path must be a non-empty string');
  });
});

describe('validateRequestMethod', () => {
  /*
  Scenario: Accepting every supported HTTP method
  Given a supported HTTP method
  When validateRequestMethod is called
  Then the method is returned
  */
  it.each(HTTP_METHODS)('should accept method %s', (method) => {
    expect(validateRequestMethod(method)).toBe(method);
  });

  /*
  Scenario: Omitting an undefined request method
  Given undefined as the method
  When validateRequestMethod is called
  Then undefined is returned
  */
  it('should return undefined for an omitted method', () => {
    expect(validateRequestMethod(undefined)).toBeUndefined();
  });

  /*
  Scenario: Rejecting invalid request methods
  Given lowercase, unknown, or non-string methods
  When validateRequestMethod is called
  Then OASMockValidationError is thrown
  */
  it.each<[string, unknown]>([
    ['lowercase', 'post'],
    ['unknown', 'BAD'],
    ['number', 1],
    ['null', null],
  ])('should reject %s method', (_name, method) => {
    const failure = captureError(() => validateRequestMethod(method));

    expect(failure).toBeInstanceOf(OASMockValidationError);
    expect((failure as Error).message).toContain('Invalid request method:');
  });
});

describe('validateAsyncProtocol', () => {
  /*
  Scenario: Accepting supported async protocols
  Given a valid async protocol
  When validateAsyncProtocol is called
  Then the protocol is returned
  */
  it.each(VALID_PROTOCOLS)('should accept protocol %s', (protocol) => {
    expect(validateAsyncProtocol(protocol)).toBe(protocol);
  });

  /*
  Scenario: Rejecting invalid async protocols
  Given unsupported, empty, or non-string protocols
  When validateAsyncProtocol is called
  Then OASMockValidationError is thrown
  */
  it.each<[string, unknown]>([
    ['unsupported', 'ftp'],
    ['empty', ''],
    ['null', null],
    ['number', 1],
  ])('should reject %s protocol', (_name, protocol) => {
    const failure = captureError(() => validateAsyncProtocol(protocol));

    expect(failure).toBeInstanceOf(OASMockValidationError);
    expect((failure as Error).message).toContain('Invalid async protocol:');
  });
});

describe('condition value validation', () => {
  /*
  Scenario: Accepting supported condition value shapes
  Given string, finite number, boolean, or object condition values
  When validateConditionValue is called
  Then validation passes
  */
  it.each<[string, unknown]>([
    ['string', 'value'],
    ['number', 42],
    ['boolean', true],
    ['object', { kind: 'x' }],
  ])('should accept %s condition values', (_name, value) => {
    expect(() => validateConditionValue(value, '{$request.query.id}')).not.toThrow();
  });

  /*
  Scenario: Rejecting unsupported condition value shapes
  Given array, null, non-finite number, function, or undefined condition values
  When validateConditionValue is called
  Then OASMockValidationError is thrown
  */
  it.each<[string, unknown]>([
    ['array', ['a']],
    ['null', null],
    ['NaN', Number.NaN],
    ['infinity', Number.POSITIVE_INFINITY],
    ['function', () => {}],
    ['undefined', undefined],
  ])('should reject %s condition values', (_name, value) => {
    const failure = captureError(() => validateConditionValue(value, '{$request.query.id}'));

    expect(failure).toBeInstanceOf(OASMockValidationError);
    expect((failure as Error).message).toBe(
      'Invalid condition value for "{$request.query.id}": expected a string, number, boolean, or object'
    );
  });

  /*
  Scenario: Validating condition maps
  Given a condition map with valid keys and values
  When validateConditionValues is called
  Then validation passes
  */
  it('should accept a valid condition map', () => {
    expect(() =>
      validateConditionValues({ '{$request.header.x}': 'a', '{$request.cookie.s}': '1' })
    ).not.toThrow();
  });

  /*
  Scenario: Rejecting empty condition keys and invalid condition values
  Given a condition map with a whitespace key or malformed value
  When validateConditionValues is called
  Then OASMockValidationError is thrown
  */
  it.each<[string, Record<string, unknown>, string]>([
    ['whitespace key', { '   ': 'value' }, 'Invalid condition key: must be a non-empty string'],
    [
      'array value',
      { '{$request.query.id}': ['1'] },
      'Invalid condition value for "{$request.query.id}": expected a string, number, boolean, or object',
    ],
    [
      'null value',
      { '{$request.query.id}': null },
      'Invalid condition value for "{$request.query.id}": expected a string, number, boolean, or object',
    ],
  ])('should reject a condition map with %s', (_name, conditions, message) => {
    const failure = captureError(() => validateConditionValues(conditions));

    expect(failure).toBeInstanceOf(OASMockValidationError);
    expect((failure as Error).message).toBe(message);
  });
});

describe('validateRequestConditions', () => {
  /*
  Scenario: Accepting valid sync request conditions
  Given path, method, query, header, and cookie conditions
  When validateRequestConditions is called
  Then the original conditions record is returned
  */
  it('should accept valid sync request conditions', () => {
    const conditions = {
      path: '/orders',
      method: 'POST' as const,
      '{$request.query.id}': '1',
      '{$request.header.x-tenant}': 'acme',
      '{$request.cookie.session}': 'abc',
    };

    expect(validateRequestConditions(conditions)).toBe(conditions);
  });

  /*
  Scenario: Rejecting malformed sync request conditions
  Given non-object conditions, missing or empty path, invalid methods, or malformed condition values
  When validateRequestConditions is called
  Then OASMockValidationError is thrown
  */
  it.each<[string, unknown, string]>([
    ['null conditions', null, 'Request conditions must be a non-null object'],
    ['array conditions', [], 'Request conditions must be a non-null object'],
    ['string conditions', 'conditions', 'Request conditions must be a non-null object'],
    ['missing path', {}, 'Request conditions path must be a non-empty string'],
    ['empty path', { path: '' }, 'Request conditions path must be a non-empty string'],
    [
      'lowercase method',
      { path: '/x', method: 'post' },
      `Invalid request method: post. Must be one of: ${HTTP_METHODS.join(', ')}`,
    ],
    [
      'unknown method',
      { path: '/x', method: 'BAD' },
      `Invalid request method: BAD. Must be one of: ${HTTP_METHODS.join(', ')}`,
    ],
    [
      'array query condition',
      { path: '/x', '{$request.query.id}': ['1'] },
      'Invalid condition value for "{$request.query.id}": expected a string, number, boolean, or object',
    ],
    [
      'null query condition',
      { path: '/x', '{$request.query.id}': null },
      'Invalid condition value for "{$request.query.id}": expected a string, number, boolean, or object',
    ],
    [
      'array header condition',
      { path: '/x', '{$request.header.x}': ['a'] },
      'Invalid condition value for "{$request.header.x}": expected a string, number, boolean, or object',
    ],
    [
      'null cookie condition',
      { path: '/x', '{$request.cookie.session}': null },
      'Invalid condition value for "{$request.cookie.session}": expected a string, number, boolean, or object',
    ],
  ])('should reject %s', (_name, conditions, message) => {
    const failure = captureError(() => validateRequestConditions(conditions));

    expect(failure).toBeInstanceOf(OASMockValidationError);
    expect((failure as Error).message).toBe(message);
  });
});

describe('response code validation', () => {
  /*
  Scenario: Accepting any integer sync response code
  Given integer codes including values outside the async range
  When validateSyncResponseCode is called
  Then the code is returned
  */
  it.each([0, 99, 200, 600])('should accept sync response code %s', (code) => {
    expect(validateSyncResponseCode(code)).toBe(code);
  });

  /*
  Scenario: Rejecting non-integer sync response codes
  Given fractional, string, or non-finite codes
  When validateSyncResponseCode is called
  Then OASMockValidationError is thrown
  */
  it.each<[string, unknown]>([
    ['fractional', 200.5],
    ['string', '200'],
    ['NaN', Number.NaN],
  ])('should reject %s sync response code', (_name, code) => {
    const failure = captureError(() => validateSyncResponseCode(code));

    expect(failure).toBeInstanceOf(OASMockValidationError);
    expect((failure as Error).message).toBe(
      `Invalid response code: ${String(code)}. Must be an integer`
    );
  });

  /*
  Scenario: Accepting async response codes in range
  Given integer codes from 100 through 599
  When validateAsyncResponseCode is called
  Then the code is returned
  */
  it.each([
    MIN_RESPONSE_CODE,
    200,
    MAX_RESPONSE_CODE,
  ])('should accept async response code %s', (code) => {
    expect(validateAsyncResponseCode(code)).toBe(code);
  });

  /*
  Scenario: Rejecting async response codes out of range or wrong type
  Given codes outside 100..599, fractional, string, or non-finite
  When validateAsyncResponseCode is called
  Then OASMockValidationError is thrown
  */
  it.each<[string, unknown]>([
    ['below range', 99],
    ['above range', 600],
    ['fractional', 200.5],
    ['string', '200'],
    ['NaN', Number.NaN],
  ])('should reject %s async response code', (_name, code) => {
    const failure = captureError(() => validateAsyncResponseCode(code));

    expect(failure).toBeInstanceOf(OASMockValidationError);
    expect((failure as Error).message).toBe(
      `Invalid response code: ${String(code)}. Must be an integer between ${MIN_RESPONSE_CODE} and ${MAX_RESPONSE_CODE}`
    );
  });
});

describe('validateResponseData', () => {
  /*
  Scenario: Accepting valid sync response data
  Given response data with code, flags, headers, and body
  When validateResponseData is called
  Then the original data is returned
  */
  it('should validate and return response data', () => {
    const data: IResponseData = {
      code: 200,
      once: true,
      validate: false,
      headers: { 'x-response': ['a', 'b'] },
      body: { ok: true },
    };

    expect(validateResponseData(data)).toBe(data);
  });

  /*
  Scenario: Rejecting malformed sync response data
  Given non-object data, invalid codes, non-boolean flags, or malformed headers
  When validateResponseData is called
  Then OASMockValidationError is thrown
  */
  it.each<[string, unknown]>([
    ['null data', null],
    ['array data', []],
    ['string data', 'data'],
    ['fractional code', { code: 200.5 }],
    ['string code', { code: '200' }],
    ['non-boolean once', { code: 200, once: 'yes' }],
    ['non-boolean validate', { code: 200, validate: 1 }],
    ['unknown key', { code: 200, typo: true }],
    ['unknown key with undefined value', { code: 200, typo: undefined }],
    ['non-object headers', { code: 200, headers: 'x' }],
    ['numeric header value', { code: 200, headers: { 'x-response': 123 } }],
    ['non-string header array entry', { code: 200, headers: { 'x-response': ['a', 1] } }],
  ])('should reject %s', (_name, data) => {
    const failure = captureError(() => validateResponseData(data));

    expect(failure).toBeInstanceOf(OASMockValidationError);
  });

  /*
  Scenario: Rejecting malformed header records
  Given a response with a non-string header value
  When validateResponseData is called
  Then the header validation error propagates
  */
  it('should reject malformed header values', () => {
    const failure = captureError(() =>
      validateResponseData({ code: 200, headers: { 'x-response': 123 } })
    );

    expect(failure).toBeInstanceOf(OASMockValidationError);
    expect((failure as Error).message).toBe(
      'Invalid header value for "x-response": expected a string or an array of strings'
    );
  });
});
