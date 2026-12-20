import { describe, expect, it } from 'vitest';
import {
  compileGlobRegex,
  GLOB_REGEX_CACHE_MAX_ENTRIES,
  GlobMatcher,
  matchGlob,
} from './glob-matcher';

describe('GlobMatcher', () => {
  /*
  Scenario: Keeping matching correct beyond the glob cache limit
  Given more distinct glob patterns than the cache limit
  When the matcher matches every pattern and re-matches the first one
  Then matching outcomes remain correct after cache eviction
  */
  it('should keep matching correctly beyond the cache limit', () => {
    const matcher = new GlobMatcher();
    const total = GLOB_REGEX_CACHE_MAX_ENTRIES + 10;
    const firstPattern = 'pattern-0*';
    const lastPattern = `pattern-${total - 1}*`;
    const patterns = Array.from({ length: total }, (_, index) => `pattern-${index}*`);

    patterns.forEach((pattern, index) => {
      expect(matcher.match(pattern, `pattern-${index}x`)).toBe(true);
    });

    expect(matcher.match(firstPattern, 'pattern-0x')).toBe(true);
    expect(matcher.match(lastPattern, 'other')).toBe(false);
  });

  /*
  Scenario: Keeping refreshed and newly matched patterns correct after overflow
  Given a full glob cache with one pattern re-matched before overflow
  When one more distinct pattern is matched
  Then refreshed, new, and evicted patterns still produce correct results
  */
  it('should keep refreshed and newly matched patterns correct after overflow', () => {
    const matcher = new GlobMatcher();
    for (let index = 0; index < GLOB_REGEX_CACHE_MAX_ENTRIES; index += 1) {
      matcher.match(`lru-${index}*`, `lru-${index}x`);
    }

    expect(matcher.match('lru-0*', 'lru-0x')).toBe(true);
    expect(matcher.match('lru-new*', 'lru-newx')).toBe(true);
    expect(matcher.match('lru-0*', 'lru-0y')).toBe(true);
    expect(matcher.match('lru-1*', 'lru-1x')).toBe(true);
    expect(matcher.match('lru-new*', 'lru-other')).toBe(false);
  });

  /*
  Scenario: Keeping matcher instances independent
  Given two matcher instances with their own caches
  When one instance matches and clears patterns
  Then the other instance still matches independently
  */
  it('should keep matcher instances independent', () => {
    const first = new GlobMatcher(2);
    const second = new GlobMatcher(2);

    expect(first.match('users.*', 'users.created')).toBe(true);
    first.clear();

    expect(first.match('users.*', 'users.created')).toBe(true);
    expect(second.match('users.*', 'users.created')).toBe(true);
    expect(second.match('users.*', 'orders.created')).toBe(false);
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
