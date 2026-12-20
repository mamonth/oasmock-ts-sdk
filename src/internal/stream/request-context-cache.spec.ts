import { describe, expect, it, vi } from 'vitest';
import { RequestContextCache } from './request-context-cache';

describe('RequestContextCache', () => {
  /*
  Scenario: Remembering and looking up a request context
  Given an empty request context cache
  When a context is remembered and looked up by id
  Then the stored context is returned
  */
  it('should remember and look up request contexts', () => {
    const cache = new RequestContextCache();

    cache.remember('r1', { method: 'GET' });

    expect(cache.lookup('r1')).toEqual({ method: 'GET' });
  });

  /*
  Scenario: Evicting the oldest request context on overflow
  Given a cache with capacity two holding two contexts
  When a third context is remembered
  Then the oldest context is evicted
  */
  it('should evict the oldest context when capacity is exceeded', () => {
    const cache = new RequestContextCache(2);

    cache.remember('r1', { method: 'GET' });
    cache.remember('r2', { method: 'POST' });
    cache.remember('r3', { method: 'PUT' });

    expect(cache.lookup('r1')).toBeUndefined();
    expect(cache.lookup('r2')).toEqual({ method: 'POST' });
    expect(cache.lookup('r3')).toEqual({ method: 'PUT' });
  });

  /*
  Scenario: Refreshing a repeated request id
  Given a cache with capacity two holding two contexts
  When the first context is remembered again and a new one is added
  Then the refreshed context remains while the second is evicted
  */
  it('should refresh insertion order when re-remembering an id', () => {
    const cache = new RequestContextCache(2);

    cache.remember('r1', { method: 'GET' });
    cache.remember('r2', { method: 'POST' });
    cache.remember('r1', { method: 'PATCH' });
    cache.remember('r3', { method: 'PUT' });

    expect(cache.lookup('r1')).toEqual({ method: 'PATCH' });
    expect(cache.lookup('r2')).toBeUndefined();
    expect(cache.lookup('r3')).toEqual({ method: 'PUT' });
  });

  /*
  Scenario: Deleting a single request context
  Given a cache holding one request context
  When the context is deleted
  Then the lookup no longer returns it
  */
  it('should delete a single request context', () => {
    const cache = new RequestContextCache();

    cache.remember('r1', { method: 'GET' });
    cache.delete('r1');

    expect(cache.lookup('r1')).toBeUndefined();
  });

  /*
  Scenario: Clearing all request contexts
  Given a cache holding two request contexts
  When the cache is cleared
  Then no contexts remain
  */
  it('should clear all request contexts', () => {
    const cache = new RequestContextCache();

    cache.remember('r1', { method: 'GET' });
    cache.remember('r2', { method: 'POST' });
    cache.clear();

    expect(cache.lookup('r1')).toBeUndefined();
    expect(cache.lookup('r2')).toBeUndefined();
  });

  /*
  Scenario: Caching a normalized request context view per entry
  Given a remembered request context with headers, query, form, and JSON body data
  When lookupNormalized is called repeatedly
  Then the same normalized view is returned with derived parsing available
  */
  it('should cache normalized request context views per entry', () => {
    const cache = new RequestContextCache();
    cache.remember('r1', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Test': 'yes' },
      query: 'page=1&page=2',
      rawBody: 'kind=form',
    });

    const normalized = cache.lookupNormalized('r1');

    expect(normalized).toBe(cache.lookupNormalized('r1'));
    expect(normalized?.isFormContentType).toBe(true);
    expect(normalized?.headersByName.get('x-test')).toBe('yes');
    expect(normalized?.queryParams.getAll('page')).toEqual(['1', '2']);
    expect(normalized?.formParams?.getAll('kind')).toEqual(['form']);
  });

  /*
  Scenario: Parsing a JSON request body once per normalized context
  Given a remembered context with a JSON raw body
  When the normalized JSON body is read repeatedly
  Then JSON.parse is invoked once for that context
  */
  it('should parse JSON body data once per normalized context', () => {
    const parseSpy = vi.spyOn(JSON, 'parse');
    try {
      const cache = new RequestContextCache();
      cache.remember('r1', { rawBody: '{"kind":"x"}' });
      const normalized = cache.lookupNormalized('r1');

      expect(normalized?.jsonBody).toEqual({ kind: 'x' });
      expect(normalized?.jsonBody).toEqual({ kind: 'x' });
      expect(parseSpy).toHaveBeenCalledTimes(1);
    } finally {
      parseSpy.mockRestore();
    }
  });

  /*
  Scenario: Evicting normalized context data with its cache entry
  Given a cache with capacity one holding a normalized context
  When a second request context is remembered
  Then the evicted entry no longer returns a normalized view
  */
  it('should evict normalized context data with its entry', () => {
    const cache = new RequestContextCache(1);
    cache.remember('r1', { rawBody: '{"kind":"x"}' });
    cache.lookupNormalized('r1');

    cache.remember('r2', { rawBody: '{"kind":"y"}' });

    expect(cache.lookupNormalized('r1')).toBeUndefined();
    expect(cache.lookupNormalized('r2')?.jsonBody).toEqual({ kind: 'y' });
  });
});
