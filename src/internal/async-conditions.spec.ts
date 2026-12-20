/*
Scenario: Validating async event and reply conditions
Given async example conditions and transport protocols
When event, reply, and closed-template validation helpers run
Then valid inputs pass and invalid contexts or identities throw clear errors
*/

import { describe, expect, it } from 'vitest';
import { OASMockValidationError } from '../errors';
import { captureError } from '../test-support/errors';
import type { TAsyncConditions, TAsyncProtocol } from '../types';
import { SDKEvent } from '../types';
import {
  ASYNC_CONDITION_MESSAGES,
  containsClosedTemplate,
  validateEventConditions,
  validateReplyConditions,
} from './async-conditions';

function expectValidationError(fn: () => unknown, message: string): void {
  const error = captureError<OASMockValidationError>(fn);

  expect(error).toBeInstanceOf(OASMockValidationError);
  expect(error.message).toBe(message);
}

describe('validateEventConditions', () => {
  /*
  Scenario: Accepting a concrete event identity
  Given an event identity name and a matching name condition plus a connection condition
  When validateEventConditions runs
  Then validation succeeds
  */
  it('should accept a concrete identity with additional context conditions', () => {
    expect(() =>
      validateEventConditions(
        {
          '{$event.name}': 'user.created',
          '{$connection.id}': 'conn-1',
        },
        'user.created'
      )
    ).not.toThrow();
  });

  /*
  Scenario: Accepting built-in event trigger names
  Given a built-in event name and a matching identity condition
  When validateEventConditions runs
  Then validation succeeds
  */
  it.each([SDKEvent.CONNECT, SDKEvent.RECEIVE])('should accept built-in event name %s', (name) => {
    expect(() => validateEventConditions({ '{$event.name}': name }, name)).not.toThrow();
  });

  /*
  Scenario: Accepting wildcard event identities with event context
  Given a wildcard or omitted identity name and an event context condition
  When validateEventConditions runs
  Then validation succeeds without an identity pin
  */
  it.each<[string, string | undefined]>([
    ['wildcard identity', SDKEvent.ANY],
    ['omitted identity', undefined],
  ])('should accept %s with event context', (_name, identity) => {
    expect(() =>
      validateEventConditions({ '{$event.data}': { type: 'object' } }, identity)
    ).not.toThrow();
  });

  /*
  Scenario: Rejecting an empty event identity name
  Given an empty identity name
  When validateEventConditions runs
  Then it throws because the event name is required
  */
  it('should reject an empty identity name', () => {
    expectValidationError(
      () => validateEventConditions({ '{$event.name}': 'x' }, ''),
      ASYNC_CONDITION_MESSAGES.eventNameRequired
    );
  });

  /*
  Scenario: Rejecting a templated event identity name
  Given an identity name containing a closed template
  When validateEventConditions runs
  Then it throws because the event name must be a literal string
  */
  it('should reject a templated identity name', () => {
    expectValidationError(
      () => validateEventConditions({ '{$event.data}': 'x' }, 'order-{$state.tenant}'),
      ASYNC_CONDITION_MESSAGES.eventNameLiteral
    );
  });

  /*
  Scenario: Rejecting event conditions without an event context
  Given missing conditions or conditions that only reference connection context
  When validateEventConditions runs
  Then it throws requiring an event-context condition
  */
  it.each<[string, TAsyncConditions | undefined]>([
    ['undefined conditions', undefined],
    ['connection-only conditions', { '{$connection.id}': 'conn-1' }],
  ])('should reject %s without event context', (_name, conditions) => {
    expectValidationError(
      () => validateEventConditions(conditions, 'user.created'),
      ASYNC_CONDITION_MESSAGES.eventContextRequired
    );
  });

  /*
  Scenario: Rejecting reply contexts on event conditions
  Given event conditions mixed with request, message, or channel contexts
  When validateEventConditions runs
  Then it throws because reply contexts belong to onReply()
  */
  it.each<[string, TAsyncConditions]>([
    [
      'request context key',
      {
        '{$request.body.id}': '1',
        '{$event.data}': 'x',
      },
    ],
    [
      'message context value',
      {
        '{$event.data}': '{$message.payload.kind}',
      },
    ],
    [
      'channel context key',
      {
        '{$channel.name}': 'updates',
        '{$event.data}': 'x',
      },
    ],
  ])('should reject mixed %s', (_name, conditions) => {
    expectValidationError(
      () => validateEventConditions(conditions, 'user.created'),
      ASYNC_CONDITION_MESSAGES.eventMixedReplyContexts
    );
  });

  /*
  Scenario: Rejecting connection conditions on HTTP event examples
  Given event conditions combined with a connection condition
  When validateEventConditions runs on the http protocol
  Then it throws because connection conditions are unsupported on HTTP
  */
  it('should reject connection conditions on http event examples', () => {
    expectValidationError(
      () =>
        validateEventConditions(
          {
            '{$event.name}': 'user.created',
            '{$connection.id}': 'conn-1',
          },
          'user.created',
          'http'
        ),
      ASYNC_CONDITION_MESSAGES.httpConnectionUnsupported
    );
  });

  /*
  Scenario: Rejecting invalid event identity condition values
  Given an event identity condition with a non-string or empty value
  When validateEventConditions runs
  Then it throws requiring a non-empty literal string
  */
  it.each<[string, unknown]>([
    ['non-string value', 123],
    ['empty value', ''],
  ])('should reject identity condition with %s', (_name, value) => {
    expectValidationError(
      () => validateEventConditions({ '{$event.name}': value }, 'user.created'),
      ASYNC_CONDITION_MESSAGES.eventIdentityString
    );
  });

  /*
  Scenario: Rejecting a templated event identity condition value
  Given an event identity condition whose value contains a closed template
  When validateEventConditions runs
  Then it throws requiring a literal string without templates
  */
  it('should reject a templated identity condition value', () => {
    expectValidationError(
      () => validateEventConditions({ '{$event.name}': '{$connection.id}' }, 'user.created'),
      ASYNC_CONDITION_MESSAGES.eventIdentityLiteral
    );
  });

  /*
  Scenario: Ignoring event namespace keys for identity validation
  Given an event condition keyed by {$event.namespace} with a templated value
  When validateEventConditions runs with a concrete identity
  Then it is not treated as the {$event.name} identity condition
  */
  it('should not treat {$event.namespace} as the event identity', () => {
    expect(() =>
      validateEventConditions(
        {
          '{$event.namespace}': '{$env.region}',
          '{$event.data}': 'x',
        },
        'user.created'
      )
    ).not.toThrow();
  });
});

describe('validateReplyConditions', () => {
  /*
  Scenario: Accepting unconditional replies
  Given undefined or empty conditions
  When validateReplyConditions runs for any protocol
  Then validation succeeds without requiring a reply context
  */
  it.each<[string, TAsyncConditions | undefined, TAsyncProtocol]>([
    ['undefined conditions on ws', undefined, 'ws'],
    ['empty conditions on http', {}, 'http'],
    ['empty conditions on signalr', {}, 'signalr'],
  ])('should accept %s', (_name, conditions, protocol) => {
    expect(() => validateReplyConditions(conditions, protocol)).not.toThrow();
  });

  /*
  Scenario: Accepting reply context conditions
  Given conditions referencing request, message, or channel contexts
  When validateReplyConditions runs
  Then validation succeeds
  */
  it.each<[string, TAsyncConditions]>([
    ['request', { '{$request.body.id}': '1' }],
    ['message', { '{$message.payload.kind}': 'ping' }],
    ['channel', { '{$channel.name}': 'updates' }],
  ])('should accept %s reply context', (_name, conditions) => {
    expect(() => validateReplyConditions(conditions, 'ws')).not.toThrow();
  });

  /*
  Scenario: Allowing connection conditions on WS and SignalR replies
  Given a message condition combined with a connection condition
  When validateReplyConditions runs on ws or signalr
  Then validation succeeds
  */
  it.each<TAsyncProtocol>([
    'ws',
    'signalr',
  ])('should allow connection conditions on %s replies', (protocol) => {
    expect(() =>
      validateReplyConditions(
        {
          '{$message.payload.kind}': 'ping',
          '{$connection.id}': 'conn-1',
        },
        protocol
      )
    ).not.toThrow();
  });

  /*
  Scenario: Rejecting connection conditions on HTTP replies
  Given a request condition combined with a connection condition
  When validateReplyConditions runs on http
  Then it throws because connection conditions are unsupported
  */
  it('should reject connection conditions on http replies', () => {
    expectValidationError(
      () =>
        validateReplyConditions(
          {
            '{$request.body.id}': '1',
            '{$connection.id}': 'conn-1',
          },
          'http'
        ),
      ASYNC_CONDITION_MESSAGES.httpConnectionUnsupported
    );
  });

  /*
  Scenario: Rejecting event contexts on replies
  Given reply conditions that reference the event context
  When validateReplyConditions runs
  Then it throws because event contexts belong to onEvent()
  */
  it('should reject event contexts on replies', () => {
    expectValidationError(
      () =>
        validateReplyConditions(
          {
            '{$event.name}': 'x',
            '{$message.payload.kind}': 'ping',
          },
          'ws'
        ),
      ASYNC_CONDITION_MESSAGES.replyEventUnsupported
    );
  });

  /*
  Scenario: Rejecting conditions without a reply context
  Given literal-only, connection-only, or malformed template conditions
  When validateReplyConditions runs
  Then it throws requiring a reply context
  */
  it.each<[string, TAsyncConditions, TAsyncProtocol]>([
    ['literal-only conditions', { static: 'value' }, 'ws'],
    ['connection-only conditions', { '{$connection.id}': 'conn-1' }, 'ws'],
    ['malformed template conditions', { '{$-}': 'value' }, 'http'],
  ])('should reject %s without a reply context', (_name, conditions, protocol) => {
    expectValidationError(
      () => validateReplyConditions(conditions, protocol),
      ASYNC_CONDITION_MESSAGES.replyContextRequired
    );
  });

  /*
  Scenario: Recognizing embedded reply template contexts
  Given conditions where a reply context template is embedded in a key or value
  When validateReplyConditions runs
  Then the embedded context is recognized and validation succeeds
  */
  it.each<[string, TAsyncConditions, TAsyncProtocol]>([
    ['embedded key template', { 'prefix-{$message.payload.kind}-suffix': 'ping' }, 'ws'],
    ['embedded value template', { 'request-id': 'prefix-{$request.body.id}-suffix' }, 'http'],
    ['embedded channel template', { 'headers.{$channel.name}': 'updates' }, 'signalr'],
  ])('should accept %s', (_name, conditions, protocol) => {
    expect(() => validateReplyConditions(conditions, protocol)).not.toThrow();
  });
});

describe('containsClosedTemplate', () => {
  /*
  Scenario: Detecting closed templates
  Given a closed template, an embedded closed template, an unclosed marker, or a plain literal
  When containsClosedTemplate runs
  Then it returns true only for closed templates
  */
  it.each<[string, string, boolean]>([
    ['a closed template', '{$event.name}', true],
    ['an embedded closed template', 'prefix-{$event.name}-suffix', true],
    ['an unclosed template', 'prefix-{$event.name', false],
    ['a plain literal', 'user.created', false],
  ])('should detect %s', (_name, value, expected) => {
    expect(containsClosedTemplate(value)).toBe(expected);
  });

  /*
  Scenario: Reusing the template matcher across calls
  Given closed-template and plain values
  When containsClosedTemplate is called repeatedly
  Then each call returns the result for its own input without retaining matcher state
  */
  it('should evaluate each call independently', () => {
    const values = ['{$event.name}', 'user.created', 'prefix-{$event.name}-suffix'];

    expect(values.map(containsClosedTemplate)).toEqual([true, false, true]);
  });
});
