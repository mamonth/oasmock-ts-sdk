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
});
