import { MOCK_PATH_SUFFIX } from '../constants';
import { OASMockValidationError } from '../errors';

function assertValidBaseUrl(baseUrl: string): void {
  if (typeof baseUrl !== 'string' || baseUrl.trim().length === 0) {
    throw new OASMockValidationError({
      message: 'Invalid base URL: expected a non-empty string',
    });
  }
  if (!/^https?:\/\//i.test(baseUrl)) {
    throw new OASMockValidationError({
      message: `Invalid base URL: "${baseUrl}" must be an absolute http:// or https:// URL`,
    });
  }
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch (cause) {
    throw new OASMockValidationError({
      message: `Invalid base URL: "${baseUrl}" must be an absolute http:// or https:// URL`,
      cause,
    });
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new OASMockValidationError({
      message: `Invalid base URL: "${baseUrl}" must use the http:// or https:// protocol`,
    });
  }
  if (parsed.search !== '' || parsed.hash !== '' || /[?#]/.test(baseUrl)) {
    throw new OASMockValidationError({
      message: `Invalid base URL: "${baseUrl}" must not contain a query string or hash`,
    });
  }
}

/**
 * Validates an absolute management-stream WebSocket URL (`ws://` or `wss://`).
 */
export function validateWebSocketUrl(url: unknown): string {
  if (typeof url !== 'string' || url.trim().length === 0) {
    throw new OASMockValidationError({
      message: 'Invalid stream URL: expected a non-empty string',
    });
  }
  if (!/^wss?:\/\//i.test(url)) {
    throw new OASMockValidationError({
      message: `Invalid stream URL: "${url}" must be an absolute ws:// or wss:// URL`,
    });
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch (cause) {
    throw new OASMockValidationError({
      message: `Invalid stream URL: "${url}" must be an absolute ws:// or wss:// URL`,
      cause,
    });
  }
  if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
    throw new OASMockValidationError({
      message: `Invalid stream URL: "${url}" must use the ws:// or wss:// protocol`,
    });
  }
  return url;
}

/**
 * Validates a base URL and trims trailing slashes before appending the mock
 * server path suffix. Only absolute `http://` and `https://` URLs without
 * query or hash components are accepted.
 */
export function normalizeBaseUrl(baseUrl: string): string {
  assertValidBaseUrl(baseUrl);
  const normalized = baseUrl.replace(/\/+$/, '');
  return `${normalized}${MOCK_PATH_SUFFIX}`;
}

function assertNoDotSegments(namespace: string): void {
  if (namespace.split('/').some((segment) => segment === '.' || segment === '..')) {
    throw new OASMockValidationError({ message: `Invalid state namespace: "${namespace}"` });
  }
}

/**
 * Normalizes a state namespace to the server's raw prefix form: trailing
 * slashes are trimmed, while a leading slash is preserved because schema
 * prefixes such as `/v1` are namespaces in their own right. The empty
 * namespace maps to the empty string. URL dot-segments (`.` and `..`) are
 * rejected because they would resolve outside the state route.
 */
export function normalizeStateNamespace(namespace?: string): string {
  if (namespace === undefined) return '';
  if (typeof namespace !== 'string') {
    throw new OASMockValidationError({
      message: `Invalid state namespace: expected a string, got ${String(namespace)}`,
    });
  }
  const normalized = namespace.replace(/\/+$/g, '');
  assertNoDotSegments(normalized);
  return normalized;
}

/**
 * Builds a state namespace URL path preserving `/` separators. The generated
 * client percent-encodes the whole path parameter, which the OASMock server
 * treats as a literal `%2F` namespace instead of a separator, so slash-bearing
 * namespaces need this safe per-segment encoding fallback.
 */
export function stateNamespacePath(namespace: string): string {
  const normalized = normalizeStateNamespace(namespace);
  const encoded = normalized.split('/').map((segment) => encodeURIComponent(segment));
  return `/state/${encoded.join('/')}`;
}

/**
 * Single-sourced namespace targeting for the generated state calls: validates
 * and normalizes the namespace and only sets the slash-preserving URL override
 * when the namespace contains a separator.
 */
export interface IStateNamespaceTarget {
  readonly namespace: string;
  readonly options: { readonly path: { readonly namespace: string }; readonly url?: string };
}

export function resolveStateNamespaceTarget(namespace?: string): IStateNamespaceTarget {
  const normalized = normalizeStateNamespace(namespace);
  const options = normalized.includes('/')
    ? { path: { namespace: normalized }, url: stateNamespacePath(normalized) }
    : { path: { namespace: normalized } };
  return { namespace: normalized, options };
}
