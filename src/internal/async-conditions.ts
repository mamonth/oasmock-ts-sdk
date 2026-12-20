import { OASMockValidationError } from '../errors';
import type { TAsyncConditions, TAsyncProtocol } from '../types';

const TEMPLATE_CONTENT_PATTERN = /^\{\$([a-zA-Z0-9_]+)(?:\.|\})/;

const REPLY_CONTEXTS = new Set(['request', 'message', 'channel']);

/**
 * Shared validation messages for async example conditions.
 */
export const ASYNC_CONDITION_MESSAGES = {
  eventContextRequired:
    'Event examples require an event-context condition (e.g. {$event.name}, {$event.data}, or {$event.<field>})',
  eventNameRequired: 'Event name is required',
  eventNameLiteral: 'Event name must be a literal string without {$...} templates',
  eventMixedReplyContexts:
    'Event examples cannot mix reply contexts ({$request.*}, {$message.*}, {$channel.*}); use onReply() instead',
  httpConnectionUnsupported:
    'Connection conditions ({$connection.*}) are not supported on HTTP targets',
  eventIdentityString: 'Event identity condition {$event.name} must be a non-empty literal string',
  eventIdentityLiteral:
    'Event identity condition {$event.name} must be a literal string without {$...} templates',
  replyEventUnsupported:
    'Reply examples cannot use the event context ({$event.*}); use onEvent() instead',
  replyContextRequired:
    'Reply conditions must reference a reply context ({$request.*}, {$message.*}, or {$channel.*})',
} as const;

function closedTemplateTokens(value: string): string[] {
  return [...value.matchAll(/\{\$[^{}]*\}/g)].map((match) => match[0]);
}

function templateContexts(value: string): string[] {
  const contexts: string[] = [];
  for (const token of closedTemplateTokens(value)) {
    const parsed = token.match(TEMPLATE_CONTENT_PATTERN);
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
  return /\{\$[^{}]*\}/.test(value);
}

function validateEventIdentityValue(conditions: TAsyncConditions): void {
  for (const [key, value] of Object.entries(conditions)) {
    const contexts = templateContexts(key);
    if (!contexts.includes('event')) continue;

    if (key.includes('{$event.name}')) {
      if (typeof value !== 'string' || value.length === 0) {
        throw new OASMockValidationError({
          message: ASYNC_CONDITION_MESSAGES.eventIdentityString,
        });
      }
      if (containsClosedTemplate(value)) {
        throw new OASMockValidationError({
          message: ASYNC_CONDITION_MESSAGES.eventIdentityLiteral,
        });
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
 * Requires at least one event-context condition ({$event.*}).
 */
export function assertEventContextPresent(conditions: TAsyncConditions | undefined): void {
  if (!referencesEventContext(conditions)) {
    throw new OASMockValidationError({ message: ASYNC_CONDITION_MESSAGES.eventContextRequired });
  }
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
    throw new OASMockValidationError({ message: ASYNC_CONDITION_MESSAGES.eventNameRequired });
  }

  if (identityName !== undefined && identityName !== '*' && containsClosedTemplate(identityName)) {
    throw new OASMockValidationError({
      message: ASYNC_CONDITION_MESSAGES.eventNameLiteral,
    });
  }

  const effective = conditions ?? {};
  const contexts = collectContexts(effective);

  if (contexts.has('request') || contexts.has('message') || contexts.has('channel')) {
    throw new OASMockValidationError({
      message: ASYNC_CONDITION_MESSAGES.eventMixedReplyContexts,
    });
  }

  if (!contexts.has('event')) {
    throw new OASMockValidationError({
      message: ASYNC_CONDITION_MESSAGES.eventContextRequired,
    });
  }

  if (protocol === 'http' && contexts.has('connection')) {
    throw new OASMockValidationError({
      message: ASYNC_CONDITION_MESSAGES.httpConnectionUnsupported,
    });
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
    throw new OASMockValidationError({
      message: ASYNC_CONDITION_MESSAGES.replyEventUnsupported,
    });
  }

  if (![...REPLY_CONTEXTS].some((context) => contexts.has(context))) {
    throw new OASMockValidationError({
      message: ASYNC_CONDITION_MESSAGES.replyContextRequired,
    });
  }

  if (contexts.has('connection') && protocol === 'http') {
    throw new OASMockValidationError({
      message: ASYNC_CONDITION_MESSAGES.httpConnectionUnsupported,
    });
  }
}

export { containsClosedTemplate };
