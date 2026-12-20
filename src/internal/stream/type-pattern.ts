import { matchGlob } from './glob-matcher';

export type TGlobMatch = (pattern: string, value: string) => boolean;

/**
 * Matches one type pattern against the given candidate type names (raw type
 * and/or canonical `type.action`). Exact matches and glob matches both count.
 */
export function matchesTypePattern(
  pattern: string,
  candidates: readonly string[],
  glob: TGlobMatch = matchGlob
): boolean {
  return candidates.some((candidate) => pattern === candidate || glob(pattern, candidate));
}

/**
 * Reports whether a `types` filter list can match any of the candidate type
 * names. An omitted list matches everything; `*` is an explicit wildcard.
 */
export function couldMatchTypeFilters(
  types: readonly string[] | undefined,
  candidates: readonly string[],
  glob: TGlobMatch = matchGlob
): boolean {
  if (!types) return true;
  return types.some((pattern) => pattern === '*' || matchesTypePattern(pattern, candidates, glob));
}
