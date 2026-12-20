import { describe, expect, it } from 'vitest';
import {
  compileGlobRegex,
  GLOB_REGEX_CACHE_MAX_ENTRIES,
  GlobMatcher,
  matchGlob,
} from './glob-matcher';

describe('GlobMatcher', () => {
  /*
  Scenario: Bounding the per-instance glob regex cache at its configured limit
  Given more distinct glob patterns than the cache limit
  When the matcher matches each pattern
  Then the cache size never exceeds the configured maximum
  */
  it('should bound the glob regex cache size per instance', () => {
    const matcher = new GlobMatcher();
    const total = GLOB_REGEX_CACHE_MAX_ENTRIES + 10;
    for (let index = 0; index < total; index += 1) {
      matcher.match(`pattern-${index}*`, `pattern-${index}x`);
    }

    expect(matcher.size).toBe(GLOB_REGEX_CACHE_MAX_ENTRIES);
  });

  /*
  Scenario: Evicting the least recently used glob regex
  Given a full glob regex cache with one pattern refreshed by a cache hit
  When one more distinct pattern is matched
  Then the refreshed pattern remains cached while the least recently used entry is evicted
  */
  it('should evict the least recently used glob regex after refresh', () => {
    const matcher = new GlobMatcher();
    for (let index = 0; index < GLOB_REGEX_CACHE_MAX_ENTRIES; index += 1) {
      matcher.match(`lru-${index}*`, `lru-${index}x`);
    }
    matcher.match('lru-0*', 'lru-0x');
    matcher.match('lru-new*', 'lru-newx');

    expect(matcher.size).toBe(GLOB_REGEX_CACHE_MAX_ENTRIES);
    expect(matcher.has('lru-0*')).toBe(true);
    expect(matcher.has('lru-1*')).toBe(false);
    expect(matcher.has('lru-new*')).toBe(true);
  });

  /*
  Scenario: Keeping separate matcher instances isolated
  Given two matcher instances using different cache limits
  When one instance compiles patterns
  Then the other instance cache remains empty
  */
  it('should isolate cache state between matcher instances', () => {
    const first = new GlobMatcher(2);
    const second = new GlobMatcher(2);

    first.match('users.*', 'users.created');

    expect(first.has('users.*')).toBe(true);
    expect(second.has('users.*')).toBe(false);
  });

  /*
  Scenario: Matching values against glob patterns with a matcher instance
  Given a glob pattern containing a wildcard and regex metacharacters
  When matches are evaluated repeatedly
  Then only values matching the pattern are accepted and results stay stable
  */
  it('should match values against cached glob patterns', () => {
    const matcher = new GlobMatcher();

    expect(matcher.match('users.*', 'users.created')).toBe(true);
    expect(matcher.match('users.*', 'users.deleted')).toBe(true);
    expect(matcher.match('orders.*', 'users.created')).toBe(false);
    expect(matcher.match('a.b[0]?', 'a.b[0]?')).toBe(true);
  });

  /*
  Scenario: Compiling glob patterns through pure helpers
  Given a glob pattern and value
  When compileGlobRegex and matchGlob operate without shared state
  Then the compiled expression is anchored and the pure matcher reports matches
  */
  it('should expose stateless glob compilation and matching helpers', () => {
    const regex = compileGlobRegex('users.*');

    expect(regex.test('users.created')).toBe(true);
    expect(regex.test('orders.created')).toBe(false);
    expect(matchGlob('users.*', 'users.created')).toBe(true);
    expect(matchGlob('users.*', 'orders.created')).toBe(false);
  });
});
