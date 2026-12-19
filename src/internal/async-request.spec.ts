/*
Scenario: Validating low-level async example request inputs at runtime
Given raw parameters passed to normalizeAsyncExampleRequest
When parameters or conditions are not non-null objects
Then the function rejects with OASMockValidationError instead of a raw TypeError
*/

import { describe, expect, it } from 'vitest';
import { OASMockValidationError } from '../errors';
import type { IAsyncExampleRequest } from '../types';
import { normalizeAsyncExampleRequest } from './async-request';

describe('normalizeAsyncExampleRequest', () => {
  /*
  Scenario: Rejecting non-object async example requests
  Given null, undefined, string, number, or array parameters
  When normalizeAsyncExampleRequest is called
  Then throws OASMockValidationError instead of a raw TypeError
  */
  it.each([
    ['null', null],
    ['undefined', undefined],
    ['string', 'request'],
    ['number', 1],
    ['array', []],
  ])('should reject %s params', (_name, params) => {
    expect(() => normalizeAsyncExampleRequest(params as unknown as IAsyncExampleRequest)).toThrow(
      OASMockValidationError
    );
  });

  /*
  Scenario: Rejecting null or non-object async conditions
  Given an async request whose conditions are null, primitive, or array
  When normalizeAsyncExampleRequest is called
  Then throws OASMockValidationError instead of a raw TypeError
  */
  it.each([
    ['null', null],
    ['string', 'conditions'],
    ['number', 1],
    ['array', []],
  ])('should reject %s conditions', (_name, conditions) => {
    expect(() =>
      normalizeAsyncExampleRequest({
        channel: '/schema/user/updates',
        conditions: conditions as unknown as Record<string, unknown>,
        payload: {},
      })
    ).toThrow(OASMockValidationError);
  });

  /*
  Scenario: Preserving valid async request normalization
  Given a valid request with empty conditions and no protocol
  When normalizeAsyncExampleRequest is called
  Then conditions are omitted and protocol defaults to ws
  */
  it('should omit empty conditions and default protocol', () => {
    expect(
      normalizeAsyncExampleRequest({ channel: '/schema/user/updates', conditions: {}, payload: {} })
    ).toEqual({
      channel: '/schema/user/updates',
      protocol: 'ws',
      payload: {},
    });
  });
});
