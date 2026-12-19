import { MOCK_PATH_SUFFIX } from '../constants';
import { OASMockValidationError } from '../errors';

/**
 * Trims trailing slashes from the base URL and appends the mock server path suffix.
 */
export function normalizeBaseUrl(baseUrl: string): string {
  const normalized = baseUrl.replace(/\/+$/, '');
  return `${normalized}${MOCK_PATH_SUFFIX}`;
}

function assertNoDotSegments(namespace: string): void {
  if (namespace.split('/').some((segment) => segment === '.' || segment === '..')) {
    throw new OASMockValidationError(`Invalid state namespace: "${namespace}"`);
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
    throw new OASMockValidationError(
      `Invalid state namespace: expected a string, got ${String(namespace)}`
    );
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
  assertNoDotSegments(namespace);
  const encoded = namespace.split('/').map((segment) => encodeURIComponent(segment));
  return `/state/${encoded.join('/')}`;
}
