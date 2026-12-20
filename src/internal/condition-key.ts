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
  if (typeof type !== 'string' || type.trim().length === 0) {
    throw new OASMockValidationError({ message: 'Condition type must be a non-empty string' });
  }
  const normalizedType = type.toLowerCase();

  if (!VALID_CONDITION_TYPE_SET.has(normalizedType)) {
    throw new OASMockValidationError({
      message: `Invalid condition type: ${type}. Must be one of: ${VALID_CONDITION_TYPES.join(', ')}`,
    });
  }

  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new OASMockValidationError({ message: 'Condition value must be a non-empty string' });
  }
  if (value.includes('{') || value.includes('}')) {
    throw new OASMockValidationError({
      message: 'Condition value must not contain braces or runtime-expression delimiters',
    });
  }

  if (PREFIXED_CONDITION_TYPE_SET.has(normalizedType)) {
    return `${CONDITION_KEY_PREFIXES[normalizedType.toUpperCase() as keyof typeof CONDITION_KEY_PREFIXES]}${value}}`;
  }

  return `${CONDITION_KEY_PREFIXES.REQUEST}${normalizedType}.${value}}`;
}
