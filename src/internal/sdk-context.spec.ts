/*
Scenario: Resolving root and scope SDK contexts
Given options and inherited parent contexts
When context resolution helpers run
Then transport creation, inheritance, and overrides follow the documented rules
*/

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HttpClient } from '../client/http';
import { createHttpClient } from '../client/http';
import { OASMockValidationError } from '../errors';
import type { IMockSDKOptions, TStreamDebugLogger } from '../types';
import {
  buildStreamUrl,
  createRootContext,
  defaultWsFactory,
  deriveScopeContext,
  type IInternalMockSDKOptions,
  type IMockSDKContext,
  INTERNAL_CONTEXT,
  resolveSdkContext,
} from './sdk-context';

const { mockCreateHttpClient } = vi.hoisted(() => ({
  mockCreateHttpClient: vi.fn(),
}));

vi.mock('../client/http', () => ({
  createHttpClient: mockCreateHttpClient,
}));

function clientFor(baseUrl: string): HttpClient {
  return { baseUrl } as unknown as HttpClient;
}

beforeEach(() => {
  mockCreateHttpClient.mockReset();
  mockCreateHttpClient.mockImplementation((baseUrl: string) => clientFor(baseUrl));
});

describe('createRootContext', () => {
  /*
  Scenario: Creating a root context with defaults
  Given a base URL and no options
  When createRootContext runs
  Then it creates the HTTP client with the raw URL and applies defaults
  */
  it('should create a root context with default settings', () => {
    const context = createRootContext('http://localhost:19191/');

    expect(mockCreateHttpClient).toHaveBeenCalledWith('http://localhost:19191/');
    expect(context.baseUrl).toBe('http://localhost:19191/');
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
  Then the HTTP client receives fetch and the context carries every option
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

    expect(mockCreateHttpClient).toHaveBeenCalledWith('http://localhost:19191', {
      fetch: fetchImpl,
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
    expect(mockCreateHttpClient).toHaveBeenCalledWith('http://localhost:19191');
  });

  /*
  Scenario: Accepting explicitly undefined root option fields
  Given every option field explicitly undefined
  When createRootContext runs
  Then defaults apply and the client is created without a fetch override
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
    expect(mockCreateHttpClient).toHaveBeenCalledWith('http://localhost:19191');
  });

  /*
  Scenario: Rejecting non-object root options
  Given null-like, primitive, array, or function option values
  When createRootContext runs
  Then it throws OASMockValidationError before creating an HTTP client
  */
  it.each<[string, unknown]>([
    ['number', 123],
    ['string', 'options'],
    ['boolean', true],
    ['array', []],
    ['function', () => {}],
  ])('should reject %s options', (_name, options) => {
    expect(() => createRootContext('http://localhost:19191', options as IMockSDKOptions)).toThrow(
      OASMockValidationError
    );
    expect(mockCreateHttpClient).not.toHaveBeenCalled();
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
    expect(() => createRootContext('http://localhost:19191', options as IMockSDKOptions)).toThrow(
      OASMockValidationError
    );
    expect(() => createRootContext('http://localhost:19191', options as IMockSDKOptions)).toThrow(
      /Unknown MockSDK option/
    );
    expect(mockCreateHttpClient).not.toHaveBeenCalled();
  });

  /*
  Scenario: Rejecting malformed root option field types
  Given option fields with wrong runtime types
  When createRootContext runs
  Then it throws OASMockValidationError before creating an HTTP client
  */
  it.each<[string, Record<string, unknown>]>([
    ['fetch number', { fetch: 123 }],
    ['fetch null', { fetch: null }],
    ['wsFactory string', { wsFactory: 'x' }],
    ['trackExamples string', { trackExamples: 'false' }],
    ['onStreamError number', { onStreamError: 123 }],
    ['onStreamDebug boolean', { onStreamDebug: true }],
  ])('should reject %s', (_name, options) => {
    expect(() => createRootContext('http://localhost:19191', options as IMockSDKOptions)).toThrow(
      OASMockValidationError
    );
    expect(mockCreateHttpClient).not.toHaveBeenCalled();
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
    mockCreateHttpClient.mockClear();

    const scope = deriveScopeContext(parent);

    expect(scope.client).toBe(parent.client);
    expect(mockCreateHttpClient).not.toHaveBeenCalled();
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
    mockCreateHttpClient.mockClear();

    const scope = deriveScopeContext(parent, { fetch: scopeFetch });

    expect(mockCreateHttpClient).toHaveBeenCalledWith('http://localhost:19191', {
      fetch: scopeFetch,
    });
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
    mockCreateHttpClient.mockClear();

    const scope = deriveScopeContext(parent, { fetch: undefined });

    expect(mockCreateHttpClient).toHaveBeenCalledWith('http://localhost:19191');
    expect(scope.client).not.toBe(parent.client);
    expect(scope.fetch).toBeUndefined();
  });

  /*
  Scenario: Sharing the client when no effective fetch changes
  Given a parent without fetch and a scope with explicit undefined fetch
  When a scope context is derived
  Then the parent client is reused without another creation call
  */
  it('should share the parent client when both fetches are undefined', () => {
    const parent = createRootContext('http://localhost:19191');
    mockCreateHttpClient.mockClear();

    const scope = deriveScopeContext(parent, { fetch: undefined });

    expect(mockCreateHttpClient).not.toHaveBeenCalled();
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
    mockCreateHttpClient.mockClear();

    const scope = deriveScopeContext(parent, null as unknown as IMockSDKOptions);

    expect(scope.trackExamples).toBe(false);
    expect(scope.client).toBe(parent.client);
    expect(mockCreateHttpClient).not.toHaveBeenCalled();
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
  Then it throws OASMockValidationError without creating a client
  */
  it.each<[string, unknown]>([
    ['number options', 123],
    ['array options', []],
    ['unknown key', { typo: true }],
    ['unknown key with undefined value', { trackExamples: undefined, typo: undefined }],
    ['fetch number', { fetch: 123 }],
    ['wsFactory string', { wsFactory: 'x' }],
    ['trackExamples string', { trackExamples: 'false' }],
    ['onStreamError number', { onStreamError: 123 }],
    ['onStreamDebug boolean', { onStreamDebug: true }],
  ])('should reject %s', (_name, options) => {
    const parent = createRootContext('http://localhost:19191');
    mockCreateHttpClient.mockClear();

    expect(() => deriveScopeContext(parent, options as IMockSDKOptions)).toThrow(
      OASMockValidationError
    );
    expect(mockCreateHttpClient).not.toHaveBeenCalled();
  });
});

describe('resolveSdkContext', () => {
  function injectContext(
    options: IMockSDKOptions,
    context: IMockSDKContext,
    enumerable = false
  ): IInternalMockSDKOptions {
    const injected: IInternalMockSDKOptions = { ...options };
    Object.defineProperty(injected, INTERNAL_CONTEXT, {
      value: context,
      enumerable,
      configurable: true,
    });
    return injected;
  }

  /*
  Scenario: Consuming an injected context once
  Given public options carrying an injected internal scope context
  When resolveSdkContext runs twice with those options
  Then the first call returns the injected context and consumes the symbol,
  and the second builds a validated root context
  */
  it('should consume an injected context once and not reuse it', () => {
    const parent = createRootContext('http://localhost:19191');
    mockCreateHttpClient.mockClear();
    const options = injectContext({ trackExamples: false }, parent);

    const injected = resolveSdkContext('http://ignored.example', options);
    expect(injected).toBe(parent);
    expect(Object.hasOwn(options, INTERNAL_CONTEXT)).toBe(false);
    expect(mockCreateHttpClient).not.toHaveBeenCalled();

    const root = resolveSdkContext('http://localhost:19191', options);
    expect(root).not.toBe(parent);
    expect(root.trackExamples).toBe(false);
    expect(mockCreateHttpClient).toHaveBeenCalledTimes(1);
  });

  /*
  Scenario: Keeping injected contexts isolated per construction
  Given one options object with an injected context and another without
  When both resolve contexts
  Then only the decorated options inherit and the other builds a root context
  */
  it('should not leak an injected context to another construction', () => {
    const parent = createRootContext('http://localhost:19191', { trackExamples: false });
    mockCreateHttpClient.mockClear();
    const injectedOptions = injectContext({}, parent);

    expect(resolveSdkContext('http://ignored.example', injectedOptions)).toBe(parent);
    const root = resolveSdkContext('http://localhost:19191', { trackExamples: true });

    expect(root).not.toBe(parent);
    expect(root.trackExamples).toBe(true);
    expect(mockCreateHttpClient).toHaveBeenCalledTimes(1);
  });

  /*
  Scenario: Ignoring the internal symbol during options validation
  Given options with an enumerable internal context symbol
  When createRootContext validates options
  Then the symbol is not treated as an unknown option key
  */
  it('should ignore the internal context symbol during option validation', () => {
    const parent = createRootContext('http://localhost:19191', { trackExamples: false });
    mockCreateHttpClient.mockClear();
    const options = injectContext({ trackExamples: true }, parent, true);

    const root = createRootContext('http://localhost:19191', options);

    expect(root).not.toBe(parent);
    expect(root.trackExamples).toBe(true);
    expect(mockCreateHttpClient).toHaveBeenCalledTimes(1);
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

describe('createHttpClient integration in sdk-context', () => {
  /*
  Scenario: Passing fetch through the context factory
  Given a root context with a custom fetch
  When the context creates its client
  Then the mocked createHttpClient receives the fetch option
  */
  it('should call createHttpClient with fetch when provided', () => {
    const fetchImpl = vi.fn() as unknown as typeof fetch;

    createRootContext('http://localhost:19191', { fetch: fetchImpl });

    expect(createHttpClient).toHaveBeenCalledWith('http://localhost:19191', {
      fetch: fetchImpl,
    });
  });
});
