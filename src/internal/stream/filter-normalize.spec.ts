import { describe, expect, it } from 'vitest';
import { OASMockValidationError } from '../../errors';
import { matchGlob, normalizeStreamFilters, validateStreamFilters } from './filter-normalize';

describe('stream filter normalization', () => {
  /*
  Scenario: Normalizing scalar filters and field maps
  Given a filter object with scalar values and body/query field maps
  When normalizeStreamFilters is called
  Then every defined filter is converted into array or field-map form
  */
  it('should normalize scalar filters and field maps', () => {
    const normalized = normalizeStreamFilters({
      events: 'user.created',
      types: ['request', 'response'],
      methods: 'GET',
      bodyFields: { kind: 'x' },
      queryFields: { page: ['1', '2'] },
    });

    expect(normalized).toEqual({
      events: ['user.created'],
      types: ['request', 'response'],
      methods: ['GET'],
      bodyFields: { kind: ['x'] },
      queryFields: { page: ['1', '2'] },
    });
  });

  /*
  Scenario: Normalizing an empty event selector
  Given a filter object with an empty event name
  When normalizeStreamFilters is called
  Then the empty event name is normalized to the wildcard
  */
  it('should normalize an empty event selector to wildcard', () => {
    const normalized = normalizeStreamFilters({ events: ['', 'user.created'] });

    expect(normalized).toEqual({ events: ['*', 'user.created'] });
  });

  /*
  Scenario: Dropping undefined and empty filter fields
  Given a filter object with empty arrays and empty field maps
  When normalizeStreamFilters is called
  Then omitted fields are not present in the normalized result
  */
  it('should omit empty filters', () => {
    const normalized = normalizeStreamFilters({
      events: [],
      bodyFields: { kind: [] },
      queryFields: {},
    });

    expect(normalized).toEqual({});
  });

  /*
  Scenario: Rejecting an invalid protocol filter
  Given a normalized filter with an unknown protocol
  When validateStreamFilters is called
  Then the protocol is rejected with a validation error
  */
  it('should reject invalid protocol filters', () => {
    const validate = () => validateStreamFilters({ protocols: ['ftp'] });

    expect(validate).toThrow(OASMockValidationError);
    expect(validate).toThrow('Invalid protocol filter: ftp');
  });

  /*
  Scenario: Rejecting a non-integer response code filter
  Given a normalized filter with a fractional status code
  When validateStreamFilters is called
  Then the response code is rejected with a validation error
  */
  it('should reject invalid response code filters', () => {
    const validate = () => validateStreamFilters({ responseCodes: [200.5] });

    expect(validate).toThrow(OASMockValidationError);
    expect(validate).toThrow('Invalid responseCode filter: 200.5');
  });

  /*
  Scenario: Matching a value against a glob pattern
  Given a glob pattern containing a wildcard
  When matchGlob is called for matching and non-matching values
  Then only values matching the pattern are accepted
  */
  it('should match values against glob patterns', () => {
    expect(matchGlob('users.*', 'users.created')).toBe(true);
    expect(matchGlob('users.*', 'orders.created')).toBe(false);
  });

  /*
  Scenario: Reusing cached glob patterns across repeated matches
  Given multiple glob patterns including regex metacharacters
  When matchGlob is called repeatedly for each pattern
  Then results remain stable and patterns do not interfere with each other
  */
  it('should reuse cached glob patterns without changing results', () => {
    expect(matchGlob('users.*', 'users.created')).toBe(true);
    expect(matchGlob('users.*', 'users.deleted')).toBe(true);
    expect(matchGlob('orders.*', 'users.created')).toBe(false);
    expect(matchGlob('a.b[0]?', 'a.b[0]?')).toBe(true);
  });
});
