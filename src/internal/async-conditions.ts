import { OASMockValidationError } from '../errors';
import type { TAsyncConditions, TAsyncProtocol } from '../types';

const CLOSED_TEMPLATE_PATTERN = /\{\$[^{}]*\}/g;
const TEMPLATE_CONTENT_PATTERN = /^\{\$([a-zA-Z0-9_]+)(?:\.|\})/;

const REPLY_CONTEXTS = new Set(['request', 'message', 'channel']);

function templateContexts(value: string): string[] {
  const matches = value.match(CLOSED_TEMPLATE_PATTERN) ?? [];
  const contexts: string[] = [];
  for (const match of matches) {
    const parsed = match.match(TEMPLATE_CONTENT_PATTERN);
    if (parsed?.[1]) contexts.push(parsed[1]);
  }
  return contexts;
}

function collectContexts(conditions: TAsyncConditions): Set<string> {
  const contexts = new Set<string>();
  for (const [key, value] of Object.entries(conditions)) {
    for (const context of templateContexts(key)) contexts.add(context);
    if (typeof value === 'string') {
      for (const context of templateContexts(value)) contexts.add(context);
    }
  }
  return contexts;
}

function containsClosedTemplate(value: string): boolean {
  CLOSED_TEMPLATE_PATTERN.lastIndex = 0;
  return CLOSED_TEMPLATE_PATTERN.test(value);
}

function validateEventIdentityValue(conditions: TAsyncConditions): void {
  for (const [key, value] of Object.entries(conditions)) {
    const contexts = templateContexts(key);
    if (!contexts.includes('event')) continue;

    if (key.includes('{$event.name}')) {
      if (typeof value !== 'string' || value.length === 0) {
        throw new OASMockValidationError(
          'Event identity condition {$event.name} must be a non-empty literal string'
        );
      }
      if (containsClosedTemplate(value)) {
        throw new OASMockValidationError(
          'Event identity condition {$event.name} must be a literal string without {$...} templates'
        );
      }
    }
  }
}

/**
 * Reports whether conditions reference the event context ({$event.*}).
 */
export function referencesEventContext(conditions: TAsyncConditions | undefined): boolean {
  return collectContexts(conditions ?? {}).has('event');
}

/**
 * Validates conditions for an event-driven async example. Server validation
 * remains authoritative; these checks provide earlier, clearer guidance.
 */
export function validateEventConditions(
  conditions: TAsyncConditions | undefined,
  identityName: string | undefined,
  protocol?: TAsyncProtocol
): void {
  if (identityName !== undefined && identityName !== '*' && identityName.length === 0) {
    throw new OASMockValidationError('Event name is required');
  }

  if (identityName !== undefined && identityName !== '*' && containsClosedTemplate(identityName)) {
    throw new OASMockValidationError(
      'Event name must be a literal string without {$...} templates'
    );
  }

  const effective = conditions ?? {};
  const contexts = collectContexts(effective);

  if (contexts.has('request') || contexts.has('message') || contexts.has('channel')) {
    throw new OASMockValidationError(
      'Event examples cannot mix reply contexts ({$request.*}, {$message.*}, {$channel.*}); use onReply() instead'
    );
  }

  if (!contexts.has('event')) {
    throw new OASMockValidationError(
      'Event examples require an event-context condition (e.g. {$event.name}, {$event.data}, or {$event.<field>})'
    );
  }

  if (protocol === 'http' && contexts.has('connection')) {
    throw new OASMockValidationError(
      'Connection conditions ({$connection.*}) are not supported on HTTP targets'
    );
  }

  validateEventIdentityValue(effective);
}

/**
 * Validates conditions for a dynamic AsyncAPI reply example.
 */
export function validateReplyConditions(
  conditions: TAsyncConditions | undefined,
  protocol: TAsyncProtocol
): void {
  const effective = conditions ?? {};
  if (Object.keys(effective).length === 0) {
    return;
  }

  const contexts = collectContexts(effective);

  if (contexts.has('event')) {
    throw new OASMockValidationError(
      'Reply examples cannot use the event context ({$event.*}); use onEvent() instead'
    );
  }

  if (![...REPLY_CONTEXTS].some((context) => contexts.has(context))) {
    throw new OASMockValidationError(
      'Reply conditions must reference a reply context ({$request.*}, {$message.*}, or {$channel.*})'
    );
  }

  if (contexts.has('connection') && protocol === 'http') {
    throw new OASMockValidationError(
      'Connection conditions ({$connection.*}) are not supported on HTTP targets'
    );
  }
}

export { containsClosedTemplate };
