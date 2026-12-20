import { describe, expect, it } from 'vitest';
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
  Scenario: Exposing derived request data from normalized views
  Given a remembered request context with headers, query, form, and JSON body data
  When lookupNormalized is called repeatedly
  Then each normalized view exposes the same derived parsing data
  */
  it('should expose derived request data from normalized views', () => {
    const cache = new RequestContextCache();
    cache.remember('r1', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Test': 'yes' },
      query: 'page=1&page=2',
      rawBody: 'kind=form',
    });

    const first = cache.lookupNormalized('r1');
    const second = cache.lookupNormalized('r1');

    expect(first?.isFormContentType).toBe(true);
    expect(second?.isFormContentType).toBe(true);
    expect(second?.headersByName.get('x-test')).toBe('yes');
    expect(second?.queryParams.getAll('page')).toEqual(['1', '2']);
    expect(second?.formParams?.getAll('kind')).toEqual(['form']);
  });

  /*
  Scenario: Keeping normalized JSON body data stable after source mutation
  Given a remembered context with a JSON raw body
  When the normalized body is read repeatedly after the source context is mutated
  Then the normalized view keeps the originally parsed body data
  */
  it('should keep parsed JSON body data stable after source mutation', () => {
    const cache = new RequestContextCache();
    const context = { rawBody: '{"kind":"x"}' };
    cache.remember('r1', context);
    const normalized = cache.lookupNormalized('r1');

    expect(normalized?.jsonBody).toEqual({ kind: 'x' });
    context.rawBody = '{"kind":"y"}';
    expect(normalized?.jsonBody).toEqual({ kind: 'x' });
    expect(cache.lookupNormalized('r1')?.jsonBody).toEqual({ kind: 'x' });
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
