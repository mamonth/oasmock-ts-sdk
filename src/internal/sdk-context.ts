import type { HttpClient } from '../client/http';
import { createHttpClient } from '../client/http';
import { OASMockValidationError } from '../errors';
import type {
  IMockSDKOptions,
  TStreamDebugLogger,
  TWebSocketFactory,
  WebSocketLike,
} from '../types';
import { isRecord } from './guards';
import { normalizeBaseUrl } from './url';

/**
 * Shared transport and defaults used by an SDK instance and its scopes.
 */
export interface IMockSDKContext {
  readonly baseUrl: string;
  readonly client: HttpClient;
  readonly fetch?: typeof fetch;
  readonly wsFactory: TWebSocketFactory;
  readonly trackExamples: boolean;
  readonly onStreamError?: (error: Error) => void;
  readonly onStreamDebug?: TStreamDebugLogger;
}

export const INTERNAL_CONTEXT: unique symbol = Symbol('oasmock.internalContext');

export interface IInternalMockSDKOptions extends IMockSDKOptions {
  [INTERNAL_CONTEXT]?: IMockSDKContext;
}

/**
 * Default WebSocket factory: uses the global WebSocket (browser/Node 22+).
 */
export function defaultWsFactory(url: string): WebSocketLike {
  if (typeof WebSocket === 'undefined') {
    throw new Error('WebSocket is not available; provide a wsFactory option to MockSDK');
  }
  return new WebSocket(url) as WebSocketLike;
}

/**
 * Builds the management-stream WebSocket URL from a base URL.
 */
export function buildStreamUrl(baseUrl: string): string {
  const normalized = normalizeBaseUrl(baseUrl);
  const streamUrl = normalized.replace(/^https?/i, (scheme) =>
    scheme.toLowerCase() === 'https' ? 'wss' : 'ws'
  );
  return `${streamUrl}/stream`;
}

interface IResolvedFields {
  fetch?: typeof fetch;
  wsFactory: TWebSocketFactory;
  trackExamples: boolean;
  onStreamError?: (error: Error) => void;
  onStreamDebug?: TStreamDebugLogger;
}

type TContextField = keyof IResolvedFields;

type TOptionValueType = 'boolean' | 'function';

interface IContextFieldSpec<K extends TContextField> {
  readonly expectedType: TOptionValueType;
  readonly resolveRoot: (options: IMockSDKOptions | null | undefined) => IResolvedFields[K];
  readonly resolveScope: (
    parent: IMockSDKContext,
    options: IMockSDKOptions | null | undefined
  ) => IResolvedFields[K];
}

function readOption<K extends keyof IMockSDKOptions>(
  options: IMockSDKOptions | null | undefined,
  key: K
): IMockSDKOptions[K] | undefined {
  if (!isRecord(options)) return undefined;
  return options[key] as IMockSDKOptions[K] | undefined;
}

function hasOwnOption(
  options: IMockSDKOptions | null | undefined,
  key: keyof IMockSDKOptions
): boolean {
  return isRecord(options) && Object.hasOwn(options, key);
}

const CONTEXT_FIELD_SPECS: {
  readonly [K in TContextField]: IContextFieldSpec<K>;
} = {
  fetch: {
    expectedType: 'function',
    resolveRoot: (options) => readOption(options, 'fetch'),
    resolveScope: (parent, options) =>
      hasOwnOption(options, 'fetch') ? readOption(options, 'fetch') : parent.fetch,
  },
  wsFactory: {
    expectedType: 'function',
    resolveRoot: (options) => readOption(options, 'wsFactory') ?? defaultWsFactory,
    resolveScope: (parent, options) => readOption(options, 'wsFactory') ?? parent.wsFactory,
  },
  trackExamples: {
    expectedType: 'boolean',
    resolveRoot: (options) => readOption(options, 'trackExamples') !== false,
    resolveScope: (parent, options) => readOption(options, 'trackExamples') ?? parent.trackExamples,
  },
  onStreamError: {
    expectedType: 'function',
    resolveRoot: (options) => readOption(options, 'onStreamError'),
    resolveScope: (parent, options) =>
      hasOwnOption(options, 'onStreamError')
        ? readOption(options, 'onStreamError')
        : parent.onStreamError,
  },
  onStreamDebug: {
    expectedType: 'function',
    resolveRoot: (options) => readOption(options, 'onStreamDebug'),
    resolveScope: (parent, options) =>
      hasOwnOption(options, 'onStreamDebug')
        ? readOption(options, 'onStreamDebug')
        : parent.onStreamDebug,
  },
};

const OPTION_TYPE_BY_KEY: ReadonlyMap<string, TOptionValueType> = new Map(
  (Object.keys(CONTEXT_FIELD_SPECS) as TContextField[]).map((key) => [
    key,
    CONTEXT_FIELD_SPECS[key].expectedType,
  ])
);

function validateOptions(options: IMockSDKOptions | null | undefined): void {
  if (options === undefined || options === null) return;
  if (!isRecord(options)) {
    throw new OASMockValidationError({ message: 'MockSDK options must be a non-null object' });
  }
  for (const [key, value] of Object.entries(options)) {
    const expectedType = OPTION_TYPE_BY_KEY.get(key);
    if (expectedType === undefined) {
      throw new OASMockValidationError({ message: `Unknown MockSDK option: ${key}` });
    }
    if (value !== undefined && typeof value !== expectedType) {
      throw new OASMockValidationError({
        message: `Invalid MockSDK option "${key}": expected ${expectedType}`,
      });
    }
  }
}

function resolveField<K extends TContextField>(
  key: K,
  options: IMockSDKOptions | null | undefined,
  parent?: IMockSDKContext
): IResolvedFields[K] {
  const spec = CONTEXT_FIELD_SPECS[key];
  return parent === undefined ? spec.resolveRoot(options) : spec.resolveScope(parent, options);
}

function resolveFields(
  options: IMockSDKOptions | null | undefined,
  parent?: IMockSDKContext
): IResolvedFields {
  return {
    fetch: resolveField('fetch', options, parent),
    wsFactory: resolveField('wsFactory', options, parent),
    trackExamples: resolveField('trackExamples', options, parent),
    onStreamError: resolveField('onStreamError', options, parent),
    onStreamDebug: resolveField('onStreamDebug', options, parent),
  };
}

function createClientFor(baseUrl: string, fetchOption: typeof fetch | undefined): HttpClient {
  return fetchOption !== undefined
    ? createHttpClient(baseUrl, { fetch: fetchOption })
    : createHttpClient(baseUrl);
}

function assembleContext(
  baseUrl: string,
  client: HttpClient,
  fields: IResolvedFields
): IMockSDKContext {
  return {
    baseUrl,
    client,
    ...(fields.fetch !== undefined ? { fetch: fields.fetch } : {}),
    wsFactory: fields.wsFactory,
    trackExamples: fields.trackExamples,
    ...(fields.onStreamError !== undefined ? { onStreamError: fields.onStreamError } : {}),
    ...(fields.onStreamDebug !== undefined ? { onStreamDebug: fields.onStreamDebug } : {}),
  };
}

/**
 * Builds a fresh context for a root client from public options.
 */
export function createRootContext(
  baseUrl: string,
  options?: IMockSDKOptions | null
): IMockSDKContext {
  validateOptions(options);
  normalizeBaseUrl(baseUrl);
  const fields = resolveFields(options);
  return assembleContext(baseUrl, createClientFor(baseUrl, fields.fetch), fields);
}

/**
 * Derives a scope context from a parent context, sharing its HTTP client unless
 * the scope explicitly supplies a different fetch implementation.
 */
export function deriveScopeContext(
  parent: IMockSDKContext,
  options?: IMockSDKOptions | null
): IMockSDKContext {
  validateOptions(options);
  const fields = resolveFields(options, parent);
  const replaceClient = hasOwnOption(options, 'fetch') && fields.fetch !== parent.fetch;
  const client = replaceClient ? createClientFor(parent.baseUrl, fields.fetch) : parent.client;
  return assembleContext(parent.baseUrl, client, fields);
}

function consumeInjectedContext(
  options: IMockSDKOptions | null | undefined
): IMockSDKContext | undefined {
  if (!isRecord(options) || !Object.hasOwn(options, INTERNAL_CONTEXT)) {
    return undefined;
  }
  const injected = options as IInternalMockSDKOptions;
  const context = injected[INTERNAL_CONTEXT];
  delete injected[INTERNAL_CONTEXT];
  return context;
}

/**
 * Resolves the context for a `MockSDK` constructor call: a one-shot internal
 * context attached to scope options by `buildScope`, otherwise a root context.
 */
export function resolveSdkContext(
  baseUrl: string,
  options?: IMockSDKOptions | null
): IMockSDKContext {
  const injected = consumeInjectedContext(options);
  return injected ?? createRootContext(baseUrl, options);
}
