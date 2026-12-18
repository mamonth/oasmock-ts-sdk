import { MOCK_PATH_SUFFIX } from '../constants';

/**
 * Trims trailing slashes from the base URL and appends the mock server path suffix.
 */
export function normalizeBaseUrl(baseUrl: string): string {
  const normalized = baseUrl.replace(/\/+$/, '');
  return `${normalized}${MOCK_PATH_SUFFIX}`;
}

/**
 * Normalizes a state namespace to the server's raw prefix form: trailing
 * slashes are trimmed, while a leading slash is preserved because schema
 * prefixes such as `/v1` are namespaces in their own right. The empty
 * namespace maps to the empty string.
 */
export function normalizeStateNamespace(namespace?: string): string {
  return (namespace ?? '').replace(/\/+$/g, '');
}
