/*
Scenario: Normalizing base URL for OASMock server
Given a base URL with or without trailing slash
When normalizeBaseUrl is called
Then returns URL with /_mock suffix and no duplicate slashes
*/

import { describe, expect, it } from 'vitest';
import { OASMockValidationError } from '../errors';
import { normalizeBaseUrl, normalizeStateNamespace, stateNamespacePath } from './url';

describe('normalizeBaseUrl', () => {
  /*
  Scenario: Normalizing URL without trailing slash
  Given base URL http://localhost:19191
  When normalizeBaseUrl is called
  Then returns http://localhost:19191/_mock
  */
  it('should add suffix to URL without trailing slash', () => {
    expect(normalizeBaseUrl('http://localhost:19191')).toBe('http://localhost:19191/_mock');
  });

  /*
  Scenario: Normalizing URL with trailing slash
  Given base URL http://localhost:19191/
  When normalizeBaseUrl is called
  Then returns http://localhost:19191/_mock (removes extra slash)
  */
  it('should handle URL with trailing slash', () => {
    expect(normalizeBaseUrl('http://localhost:19191/')).toBe('http://localhost:19191/_mock');
  });

  /*
  Scenario: Normalizing URL with multiple trailing slashes
  Given base URL http://localhost:19191//
  When normalizeBaseUrl is called
  Then returns http://localhost:19191/_mock (removes all extra slashes)
  */
  it('should handle URL with multiple trailing slashes', () => {
    expect(normalizeBaseUrl('http://localhost:19191//')).toBe('http://localhost:19191/_mock');
  });

  /*
  Scenario: Normalizing URL with path segments
  Given base URL http://example.com/api
  When normalizeBaseUrl is called
  Then returns http://example.com/api/_mock
  */
  it('should preserve path segments before adding suffix', () => {
    expect(normalizeBaseUrl('http://example.com/api')).toBe('http://example.com/api/_mock');
  });
});

describe('normalizeStateNamespace', () => {
  /*
  Scenario: Preserving a leading slash schema prefix while trimming trailing slashes
  Given namespaces written as schema prefixes with leading and trailing slashes
  When normalizeStateNamespace is called
  Then the leading slash is kept and only trailing slashes are removed
  */
  it('should preserve leading slash and trim trailing slashes', () => {
    expect(normalizeStateNamespace('/v1/')).toBe('/v1');
    expect(normalizeStateNamespace('api/v2//')).toBe('api/v2');
    expect(normalizeStateNamespace('/')).toBe('');
  });

  /*
  Scenario: Normalizing an omitted namespace
  Given an undefined namespace
  When normalizeStateNamespace is called
  Then returns the empty namespace
  */
  it('should map an omitted namespace to empty', () => {
    expect(normalizeStateNamespace()).toBe('');
    expect(normalizeStateNamespace('')).toBe('');
  });

  /*
  Scenario: Rejecting non-string state namespaces
  Given null, number, boolean, object, array, or symbol namespace values
  When normalizeStateNamespace is called
  Then throws OASMockValidationError instead of a raw TypeError
  */
  it.each([
    ['null', null],
    ['number', 123],
    ['boolean', true],
    ['object', {}],
    ['array', []],
    ['symbol', Symbol('namespace')],
  ])('should reject %s namespace', (_name, namespace) => {
    expect(() => normalizeStateNamespace(namespace as unknown as string)).toThrow(
      OASMockValidationError
    );
  });

  /*
  Scenario: Rejecting URL dot-segment namespaces
  Given a namespace that normalizes to "." or ".."
  When normalizeStateNamespace is called
  Then throws a clear error instead of returning a dot-segment
  */
  it.each([
    '.',
    '..',
    './',
    '../',
    '/..',
    'a/../b',
  ])('should reject dot-segment namespace %s', (namespace) => {
    expect(() => normalizeStateNamespace(namespace)).toThrow(OASMockValidationError);
    expect(() => normalizeStateNamespace(namespace)).toThrow(/Invalid state namespace/);
  });
});

describe('stateNamespacePath', () => {
  /*
  Scenario: Building slash-preserving state paths
  Given namespaces with slash separators and special characters
  When stateNamespacePath is called
  Then preserves slash separators and encodes each segment
  */
  it.each([
    ['/v1', '/state//v1'],
    ['api/v2', '/state/api/v2'],
    ['api/a b/c?d#e%', '/state/api/a%20b/c%3Fd%23e%25'],
  ])('should encode namespace %s into %s', (namespace, expected) => {
    expect(stateNamespacePath(namespace)).toBe(expected);
  });

  /*
  Scenario: Rejecting dot-segment paths
  Given a namespace containing a URL dot-segment
  When stateNamespacePath is called
  Then throws a clear error instead of building an escaping path
  */
  it.each(['.', '..', 'a/../b'])('should reject dot-segment namespace %s', (namespace) => {
    expect(() => stateNamespacePath(namespace)).toThrow(OASMockValidationError);
    expect(() => stateNamespacePath(namespace)).toThrow(/Invalid state namespace/);
  });
});
