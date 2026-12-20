import { OASMockValidationError } from './errors';
import { toConditionKey } from './internal/condition-key';
import { assertRecord, isPlainObject } from './internal/guards';
import { normalizeRequiredHeaders } from './internal/headers';
import type { IExampleRegistrar } from './internal/ports';
import {
  validateConditionValue,
  validateExampleRegistrar,
  validateRequestConditions,
} from './internal/validation';
import type {
  CookieRecord,
  HeaderRecord,
  IRequestConditions,
  IResponseData,
  TConditionType,
  URLSearchParamsInit,
} from './types';

function isIterable(value: unknown): value is Iterable<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { [Symbol.iterator]?: unknown })[Symbol.iterator] === 'function'
  );
}

const INVALID_SEARCH_PARAMS_TYPE_MESSAGE =
  'Search params must be a URLSearchParams, string, object, or iterable of entries';

function invalidSearchParamsType(): never {
  throw new OASMockValidationError({ message: INVALID_SEARCH_PARAMS_TYPE_MESSAGE });
}

function isStringPair(value: unknown): value is [string, string] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === 'string' &&
    typeof value[1] === 'string'
  );
}

function parseSearchParamEntry(entry: unknown, index: number): [string, string] {
  if (!isStringPair(entry)) {
    throw new OASMockValidationError({
      message: `Invalid search param entry at index ${index}: expected a [string, string] pair`,
    });
  }
  return [entry[0], entry[1]];
}

function parseIterableSearchParams(params: Iterable<unknown>): [string, string][] {
  return Array.from(params, (entry, index) => parseSearchParamEntry(entry, index));
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function parseRecordSearchParam(key: string, value: unknown): [string, string][] {
  if (typeof value === 'string') {
    return [[key, value]];
  }
  if (isStringArray(value)) {
    return value.map((item): [string, string] => [key, item]);
  }
  throw new OASMockValidationError({
    message: `Invalid search param "${key}": expected a string or an array of strings`,
  });
}

function parseRecordSearchParams(params: Record<string, unknown>): [string, string][] {
  return Object.entries(params).flatMap(([key, value]) => parseRecordSearchParam(key, value));
}

/**
 * Fluent builder that accumulates request-matching conditions for a single mock
 * example. Instances are created by MockSDK.onRequest().
 */
export class MockSDKRequest {
  readonly sdk: IExampleRegistrar;
  readonly conditions: IRequestConditions;

  /**
   * Creates a request builder bound to the given SDK. Prefer creating instances
   * via MockSDK.onRequest().
   */
  constructor(sdk: IExampleRegistrar, conditions: IRequestConditions) {
    this.sdk = validateExampleRegistrar(sdk);
    this.conditions = { ...validateRequestConditions(conditions) };
  }

  private addConditionMap(
    type: 'body' | 'state',
    record: Record<string, unknown>,
    label: string
  ): this {
    const conditions = assertRecord(record, label);
    for (const [key, value] of Object.entries(conditions)) {
      const conditionKey = toConditionKey(type, key);
      validateConditionValue(value, conditionKey);
      this.conditions[conditionKey] = value;
    }
    return this;
  }

  /**
   * Adds header match conditions. Returns this builder for chaining.
   */
  withHeaders(headers: HeaderRecord): this {
    const normalized = normalizeRequiredHeaders(headers, 'Headers');
    for (const [key, value] of Object.entries(normalized)) {
      this.conditions[toConditionKey('header', key)] = value;
    }
    return this;
  }

  /**
   * Adds body field match conditions keyed by field path (e.g. `items.id`).
   * Returns this builder for chaining.
   */
  withBody(body: Record<string, unknown>): this {
    return this.addConditionMap('body', body, 'Body conditions');
  }

  /**
   * Adds state field match conditions keyed by state key/path. Returns this
   * builder for chaining.
   */
  withState(state: Record<string, unknown>): this {
    return this.addConditionMap('state', state, 'State conditions');
  }

  /**
   * Adds environment variable match conditions. Returns this builder for
   * chaining.
   */
  withEnv(env: Record<string, string>): this {
    const conditions = assertRecord(env, 'Env conditions');
    for (const [key, value] of Object.entries(conditions)) {
      if (typeof value !== 'string') {
        throw new OASMockValidationError({
          message: `Invalid env condition for "${key}": value must be a string`,
        });
      }
      this.conditions[toConditionKey('env', key)] = value;
    }
    return this;
  }

  /**
   * Adds one runtime-expression condition for the given condition type.
   * Returns this builder for chaining.
   */
  withCondition(type: TConditionType, key: string, value: unknown): this {
    const conditionKey = toConditionKey(type, key);
    validateConditionValue(value, conditionKey);
    this.conditions[conditionKey] = value;
    return this;
  }

  /**
   * Adds query parameter match conditions. Returns this builder for chaining.
   */
  withSearchParams(params: URLSearchParamsInit): this {
    const searchParams = this.normalizeURLSearchParams(params);
    const newConditions = Object.fromEntries(
      Array.from(searchParams.keys()).map((key) => [
        toConditionKey('query', key),
        searchParams.getAll(key).join(','),
      ])
    );
    Object.assign(this.conditions, newConditions);
    return this;
  }

  /**
   * Normalizes any accepted URLSearchParamsInit form into a URLSearchParams,
   * validating runtime shapes so malformed inputs reject locally.
   */
  private normalizeURLSearchParams(params: URLSearchParamsInit): URLSearchParams {
    if (params instanceof URLSearchParams) {
      return params;
    }
    if (typeof params === 'string') {
      return new URLSearchParams(params);
    }
    if (params === null || params === undefined || typeof params !== 'object') {
      return invalidSearchParamsType();
    }
    if (isIterable(params)) {
      return new URLSearchParams(parseIterableSearchParams(params));
    }
    if (!isPlainObject(params)) {
      return invalidSearchParamsType();
    }
    return new URLSearchParams(parseRecordSearchParams(params));
  }

  /**
   * Adds cookie match conditions. Returns this builder for chaining.
   */
  withCookies(cookies: CookieRecord): this {
    const record = assertRecord<CookieRecord>(cookies, 'Cookies');
    for (const [key, value] of Object.entries(record)) {
      if (typeof value !== 'string') {
        throw new OASMockValidationError({
          message: `Invalid cookie "${key}": value must be a string`,
        });
      }
      this.conditions[toConditionKey('cookie', key)] = value;
    }
    return this;
  }

  /**
   * Registers the mock example with the accumulated conditions and returns its ID.
   */
  async respondWith(responseData: IResponseData): Promise<string> {
    return this.sdk.setExample(this.conditions, responseData);
  }

  /**
   * Registers a mock example that the server returns only once, then discards.
   * Returns the example ID.
   */
  async respondWithOnce(responseData: IResponseData): Promise<string> {
    const data = assertRecord<IResponseData>(responseData, 'Response data');
    return this.sdk.setExample(this.conditions, { ...data, once: true });
  }
}
