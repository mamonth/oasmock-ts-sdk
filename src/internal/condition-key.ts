import {
  CONDITION_KEY_PREFIXES,
  type ConditionType,
  PREFIXED_CONDITION_TYPES,
  VALID_CONDITION_TYPES,
} from '../constants';
import { OASMockValidationError } from '../errors';

const PREFIXED_CONDITION_KEY = new Set<string>(PREFIXED_CONDITION_TYPES);

/**
 * Builds a runtime-expression condition key (e.g. `{$request.query.foo}`,
 * `{$event.name}`) from a condition type and value. Throws for unsupported
 * condition types.
 */
export function toConditionKey(type: string, value: string): string {
  const normalizedType = type.toLowerCase();

  if (!VALID_CONDITION_TYPES.includes(normalizedType as ConditionType)) {
    throw new OASMockValidationError(
      `Invalid condition type: ${type}. Must be one of: ${VALID_CONDITION_TYPES.join(', ')}`
    );
  }

  if (PREFIXED_CONDITION_KEY.has(normalizedType)) {
    return `${CONDITION_KEY_PREFIXES[normalizedType.toUpperCase() as keyof typeof CONDITION_KEY_PREFIXES]}${value}}`;
  }

  return `${CONDITION_KEY_PREFIXES.REQUEST}${normalizedType}.${value}}`;
}
