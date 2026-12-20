/*
Scenario: Resolving root and scope SDK contexts
Given options and inherited parent contexts
When context resolution helpers run
Then transport creation, inheritance, and overrides follow the documented rules
*/

import { describe, expect, it, vi } from 'vitest';
import { OASMockValidationError } from '../errors';
import { captureError } from '../test-support/errors';
import type { IMockSDKOptions, TStreamDebugLogger } from '../types';
import {
  buildStreamUrl,
  createRootContext,
  defaultWsFactory,
  deriveScopeContext,
  resolveSdkContext,
} from './sdk-context';

describe('createRootContext', () => {
  /*
  Scenario: Creating a root context with defaults
  Given a base URL and no options
  When createRootContext runs
  Then it creates a context with the raw URL and applies defaults
  */
  it('should create a root context with default settings', () => {
    const context = createRootContext('http://localhost:19191/');

    expect(context.baseUrl).toBe('http://localhost:19191/');
    expect(context.client).toBeDefined();
    expect(context.wsFactory).toBe(defaultWsFactory);
    expect(context.trackExamples).toBe(true);
    expect(context.fetch).toBeUndefined();
    expect(context.onStreamError).toBeUndefined();
    expect(context.onStreamDebug).toBeUndefined();
  });

  /*
  Scenario: Applying explicit root options
  Given custom fetch, WebSocket factory, tracking, and stream hooks
  When createRootContext runs
  Then the context carries every option
  */
  it('should resolve explicit root options', () => {
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    const wsFactory = vi.fn() as IMockSDKOptions['wsFactory'];
    const onStreamError = vi.fn();
    const onStreamDebug = vi.fn() as TStreamDebugLogger;

    const context = createRootContext('http://localhost:19191', {
      fetch: fetchImpl,
      wsFactory,
      trackExamples: false,
      onStreamError,
      onStreamDebug,
    });

    expect(context).toMatchObject({
      fetch: fetchImpl,
      wsFactory,
      trackExamples: false,
      onStreamError,
      onStreamDebug,
    });
  });

  /*
  Scenario: Tolerating null runtime options
  Given null passed as options from JavaScript
  When createRootContext runs
  Then it falls back to defaults without throwing
  */
  it('should ignore null options', () => {
    const context = createRootContext('http://localhost:19191', null as unknown as IMockSDKOptions);

    expect(context.trackExamples).toBe(true);
    expect(context.wsFactory).toBe(defaultWsFactory);
  });

  /*
  Scenario: Accepting explicitly undefined root option fields
  Given every option field explicitly undefined
  When createRootContext runs
  Then defaults apply
  */
  it('should accept explicit undefined option fields', () => {
    const context = createRootContext('http://localhost:19191', {
      fetch: undefined,
      wsFactory: undefined,
      trackExamples: undefined,
      onStreamError: undefined,
      onStreamDebug: undefined,
    });

    expect(context.trackExamples).toBe(true);
    expect(context.wsFactory).toBe(defaultWsFactory);
  });

  /*
  Scenario: Rejecting non-object root options
  Given null-like, primitive, array, or function option values
  When createRootContext runs
  Then it throws OASMockValidationError
  */
  it.each<[string, unknown]>([
    ['number', 123],
    ['string', 'options'],
    ['boolean', true],
    ['array', []],
    ['function', () => {}],
  ])('should reject %s options', (_name, options) => {
    const failure = captureError(() =>
      createRootContext('http://localhost:19191', options as IMockSDKOptions)
    );

    expect(failure).toBeInstanceOf(OASMockValidationError);
    expect((failure as Error).message).toBe('MockSDK options must be a non-null object');
  });

  /*
  Scenario: Rejecting unknown root option keys
  Given own option keys that are not part of IMockSDKOptions
  When createRootContext runs
  Then it throws OASMockValidationError naming the unknown key
  */
  it.each<[string, Record<string, unknown>]>([
    ['typo key', { typo: true }],
    ['typo key with undefined value', { fetch: undefined, typo: undefined }],
    ['misspelled trackExamples', { trackexamples: false }],
  ])('should reject unknown option %s', (_name, options) => {
    const failure = captureError(() =>
      createRootContext('http://localhost:19191', options as IMockSDKOptions)
    );

    expect(failure).toBeInstanceOf(OASMockValidationError);
    expect((failure as Error).message).toMatch(/Unknown MockSDK option/);
  });

  /*
  Scenario: Rejecting malformed root option field types
  Given option fields with wrong runtime types
  When createRootContext runs
  Then it throws OASMockValidationError naming the invalid option
  */
  it.each<[string, Record<string, unknown>, string]>([
    ['fetch number', { fetch: 123 }, 'Invalid MockSDK option "fetch": expected function'],
    ['fetch null', { fetch: null }, 'Invalid MockSDK option "fetch": expected function'],
    [
      'wsFactory string',
      { wsFactory: 'x' },
      'Invalid MockSDK option "wsFactory": expected function',
    ],
    [
      'trackExamples string',
      { trackExamples: 'false' },
      'Invalid MockSDK option "trackExamples": expected boolean',
    ],
    [
      'onStreamError number',
      { onStreamError: 123 },
      'Invalid MockSDK option "onStreamError": expected function',
    ],
    [
      'onStreamDebug boolean',
      { onStreamDebug: true },
      'Invalid MockSDK option "onStreamDebug": expected function',
    ],
  ])('should reject %s', (_name, options, message) => {
    const failure = captureError(() =>
      createRootContext('http://localhost:19191', options as IMockSDKOptions)
    );

    expect(failure).toBeInstanceOf(OASMockValidationError);
    expect((failure as Error).message).toBe(message);
  });
});

describe('deriveScopeContext', () => {
  /*
  Scenario: Inheriting a parent transport and options
  Given a parent context with custom transport options
  When a scope context is derived without options
  Then it shares the HTTP client and inherits every setting
  */
  it('should inherit the parent client and settings', () => {
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    const wsFactory = vi.fn() as IMockSDKOptions['wsFactory'];
    const onStreamError = vi.fn();
    const onStreamDebug = vi.fn() as TStreamDebugLogger;
    const parent = createRootContext('https://example.com', {
      fetch: fetchImpl,
      wsFactory,
      trackExamples: false,
      onStreamError,
      onStreamDebug,
    });

    const scope = deriveScopeContext(parent);

    expect(scope.client).toBe(parent.client);
    expect(scope).toMatchObject({
      baseUrl: 'https://example.com',
      fetch: fetchImpl,
      wsFactory,
      trackExamples: false,
      onStreamError,
      onStreamDebug,
    });
  });

  /*
  Scenario: Giving a scope a different fetch implementation
  Given a parent with a custom fetch
  When a scope supplies another fetch
  Then a fresh client uses the scope fetch while the parent stays unchanged
  */
  it('should create a new client for a different fetch', () => {
    const parentFetch = vi.fn() as unknown as typeof fetch;
    const scopeFetch = vi.fn() as unknown as typeof fetch;
    const parent = createRootContext('http://localhost:19191', { fetch: parentFetch });

    const scope = deriveScopeContext(parent, { fetch: scopeFetch });

    expect(scope.client).not.toBe(parent.client);
    expect(scope.fetch).toBe(scopeFetch);
    expect(parent.fetch).toBe(parentFetch);
  });

  /*
  Scenario: Disabling an inherited fetch with explicit undefined
  Given a parent with a custom fetch
  When a scope passes fetch explicitly undefined
  Then a fresh default client is created and fetch is cleared
  */
  it('should clear an inherited fetch when explicitly undefined', () => {
    const parentFetch = vi.fn() as unknown as typeof fetch;
    const parent = createRootContext('http://localhost:19191', { fetch: parentFetch });

    const scope = deriveScopeContext(parent, { fetch: undefined });

    expect(scope.client).not.toBe(parent.client);
    expect(scope.fetch).toBeUndefined();
  });

  /*
  Scenario: Sharing the client when no effective fetch changes
  Given a parent without fetch and a scope with explicit undefined fetch
  When a scope context is derived
  Then the parent client is reused
  */
  it('should share the parent client when both fetches are undefined', () => {
    const parent = createRootContext('http://localhost:19191');

    const scope = deriveScopeContext(parent, { fetch: undefined });

    expect(scope.client).toBe(parent.client);
  });

  /*
  Scenario: Overriding inherited option fields
  Given a parent with tracking and stream hooks enabled
  When a scope supplies tracking, WebSocket factory, and explicit undefined hooks
  Then overrides apply and explicit undefined hooks disable inheritance
  */
  it('should override tracking, wsFactory, and hooks', () => {
    const parentWsFactory = vi.fn() as IMockSDKOptions['wsFactory'];
    const scopeWsFactory = vi.fn() as IMockSDKOptions['wsFactory'];
    const parent = createRootContext('http://localhost:19191', {
      wsFactory: parentWsFactory,
      trackExamples: false,
      onStreamError: vi.fn(),
      onStreamDebug: vi.fn(),
    });

    const scope = deriveScopeContext(parent, {
      wsFactory: scopeWsFactory,
      trackExamples: true,
      onStreamError: undefined,
      onStreamDebug: undefined,
    });

    expect(scope.wsFactory).toBe(scopeWsFactory);
    expect(scope.trackExamples).toBe(true);
    expect(scope.onStreamError).toBeUndefined();
    expect(scope.onStreamDebug).toBeUndefined();
  });

  /*
  Scenario: Tolerating null scope options
  Given a parent context and null passed as scope options
  When deriveScopeContext runs
  Then it inherits the parent settings without throwing
  */
  it('should ignore null scope options', () => {
    const parent = createRootContext('http://localhost:19191', { trackExamples: false });

    const scope = deriveScopeContext(parent, null as unknown as IMockSDKOptions);

    expect(scope.trackExamples).toBe(false);
    expect(scope.client).toBe(parent.client);
  });

  /*
  Scenario: Inheriting wsFactory and trackExamples through explicit undefined
  Given a parent with a custom WebSocket factory and tracking disabled
  When a scope passes both fields explicitly undefined
  Then the parent values are inherited
  */
  it('should inherit wsFactory and trackExamples from explicit undefined', () => {
    const parentWsFactory = vi.fn() as IMockSDKOptions['wsFactory'];
    const parent = createRootContext('http://localhost:19191', {
      wsFactory: parentWsFactory,
      trackExamples: false,
    });

    const scope = deriveScopeContext(parent, {
      wsFactory: undefined,
      trackExamples: undefined,
    });

    expect(scope.wsFactory).toBe(parentWsFactory);
    expect(scope.trackExamples).toBe(false);
  });

  /*
  Scenario: Rejecting malformed scope options before deriving context
  Given non-object scope options, unknown keys, or wrong field types
  When deriveScopeContext runs
  Then it throws OASMockValidationError
  */
  it.each<[string, unknown, string]>([
    ['number options', 123, 'MockSDK options must be a non-null object'],
    ['array options', [], 'MockSDK options must be a non-null object'],
    ['unknown key', { typo: true }, 'Unknown MockSDK option: typo'],
    [
      'unknown key with undefined value',
      { trackExamples: undefined, typo: undefined },
      'Unknown MockSDK option: typo',
    ],
    ['fetch number', { fetch: 123 }, 'Invalid MockSDK option "fetch": expected function'],
    [
      'wsFactory string',
      { wsFactory: 'x' },
      'Invalid MockSDK option "wsFactory": expected function',
    ],
    [
      'trackExamples string',
      { trackExamples: 'false' },
      'Invalid MockSDK option "trackExamples": expected boolean',
    ],
    [
      'onStreamError number',
      { onStreamError: 123 },
      'Invalid MockSDK option "onStreamError": expected function',
    ],
    [
      'onStreamDebug boolean',
      { onStreamDebug: true },
      'Invalid MockSDK option "onStreamDebug": expected function',
    ],
  ])('should reject %s', (_name, options, message) => {
    const parent = createRootContext('http://localhost:19191');

    const failure = captureError(() => deriveScopeContext(parent, options as IMockSDKOptions));

    expect(failure).toBeInstanceOf(OASMockValidationError);
    expect((failure as Error).message).toBe(message);
  });
});

describe('resolveSdkContext', () => {
  /*
  Scenario: Building a root context from public options
  Given a base URL and public options
  When resolveSdkContext runs
  Then it applies the options to a fresh root context
  */
  it('should build a root context from public options', () => {
    const fetchImpl = vi.fn() as unknown as typeof fetch;

    const context = resolveSdkContext('http://localhost:19191', {
      fetch: fetchImpl,
      trackExamples: false,
    });

    expect(context.baseUrl).toBe('http://localhost:19191');
    expect(context.fetch).toBe(fetchImpl);
    expect(context.trackExamples).toBe(false);
  });

  /*
  Scenario: Rejecting malformed public options
  Given an unknown option key
  When resolveSdkContext runs
  Then it throws OASMockValidationError naming the unknown key
  */
  it('should validate public options', () => {
    const failure = captureError(() =>
      resolveSdkContext('http://localhost:19191', { typo: true } as IMockSDKOptions)
    );

    expect(failure).toBeInstanceOf(OASMockValidationError);
    expect((failure as Error).message).toBe('Unknown MockSDK option: typo');
  });
});

describe('buildStreamUrl', () => {
  /*
  Scenario: Deriving WebSocket stream URLs
  Given http and https base URLs with trailing slashes
  When buildStreamUrl runs
  Then it normalizes the base URL and maps http(s) to ws(s)
  */
  it.each([
    ['http://localhost:19191', 'ws://localhost:19191/_mock/stream'],
    ['http://localhost:19191/', 'ws://localhost:19191/_mock/stream'],
    ['https://example.com/', 'wss://example.com/_mock/stream'],
  ])('should build %s as %s', (baseUrl, expected) => {
    expect(buildStreamUrl(baseUrl)).toBe(expected);
  });
});
