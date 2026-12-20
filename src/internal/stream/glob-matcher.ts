export const GLOB_REGEX_CACHE_MAX_ENTRIES = 512;

function escapeGlobSegment(segment: string): string {
  return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Compiles a glob pattern where '*' matches any sequence into an anchored
 * regular expression. Pure helper; repeated matching should use GlobMatcher
 * to reuse compiled patterns through its bounded LRU cache.
 */
export function compileGlobRegex(pattern: string): RegExp {
  return new RegExp(`^${pattern.split('*').map(escapeGlobSegment).join('.*')}$`);
}

/**
 * Stateless glob match helper. Use GlobMatcher when repeated matching needs a
 * bounded per-instance regex cache.
 */
export function matchGlob(pattern: string, value: string): boolean {
  return compileGlobRegex(pattern).test(value);
}

/**
 * Encapsulated bounded LRU cache of compiled glob regular expressions.
 * Instances hold no cross-connection shared state.
 */
export class GlobMatcher {
  private readonly cache = new Map<string, RegExp>();

  constructor(private readonly maxEntries = GLOB_REGEX_CACHE_MAX_ENTRIES) {}

  get size(): number {
    return this.cache.size;
  }

  has(pattern: string): boolean {
    return this.cache.has(pattern);
  }

  clear(): void {
    this.cache.clear();
  }

  compile(pattern: string): RegExp {
    const cached = this.cache.get(pattern);
    if (cached) {
      this.cache.delete(pattern);
      this.cache.set(pattern, cached);
      return cached;
    }

    const regex = compileGlobRegex(pattern);
    if (this.cache.size >= this.maxEntries) {
      const leastRecentlyUsed = this.cache.keys().next().value;
      if (leastRecentlyUsed !== undefined) this.cache.delete(leastRecentlyUsed);
    }
    this.cache.set(pattern, regex);
    return regex;
  }

  match(pattern: string, value: string): boolean {
    return this.compile(pattern).test(value);
  }
}
