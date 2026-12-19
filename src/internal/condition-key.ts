import {
  CONDITION_KEY_PREFIXES,
  PREFIXED_CONDITION_TYPE_SET,
  VALID_CONDITION_TYPE_SET,
  VALID_CONDITION_TYPES,
} from '../constants';
import { OASMockValidationError } from '../errors';

/**
 * Builds a runtime-expression condition key (e.g. `{$request.query.foo}`,
 * `{$event.name}`) from a condition type and value. Throws for unsupported
 * condition types.
 */
export function toConditionKey(type: string, value: string): string {
  const normalizedType = type.toLowerCase();

  if (!VALID_CONDITION_TYPE_SET.has(normalizedType)) {
    throw new OASMockValidationError(
      `Invalid condition type: ${type}. Must be one of: ${VALID_CONDITION_TYPES.join(', ')}`
    );
  }

  if (PREFIXED_CONDITION_TYPE_SET.has(normalizedType)) {
    return `${CONDITION_KEY_PREFIXES[normalizedType.toUpperCase() as keyof typeof CONDITION_KEY_PREFIXES]}${value}}`;
  }

  return `${CONDITION_KEY_PREFIXES.REQUEST}${normalizedType}.${value}}`;
}
