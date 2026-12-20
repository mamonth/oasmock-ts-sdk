import { isRecord } from '../guards';

export interface IStreamRequestContext {
  method?: string;
  path?: string;
  resolvedPath?: string;
  protocol?: string;
  query?: string;
  headers?: Record<string, string | string[]>;
  contentType?: string;
  body?: unknown;
  rawBody?: string;
}

export interface INormalizedStreamRequestContext extends IStreamRequestContext {
  readonly queryParams: URLSearchParams;
  readonly headersByName: ReadonlyMap<string, string>;
  readonly isFormContentType: boolean;
  readonly rawBodyTextValue: string | undefined;
  readonly formParams: URLSearchParams | undefined;
  readonly jsonBody: unknown;
  readonly bodyRecord: Record<string, unknown> | undefined;
}

function buildHeadersByName(
  headers: Record<string, string | string[]> | undefined
): ReadonlyMap<string, string> {
  const result = new Map<string, string>();
  if (!headers) return result;
  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    if (result.has(lower)) continue;
    result.set(lower, Array.isArray(value) ? (value[0] ?? '') : value);
  }
  return result;
}

function rawBodyText(context: IStreamRequestContext): string | undefined {
  if (typeof context.rawBody === 'string' && context.rawBody.length > 0) return context.rawBody;
  if (typeof context.body === 'string' && context.body.length > 0) return context.body;
  return undefined;
}

class NormalizedStreamRequestContext implements INormalizedStreamRequestContext {
  readonly method?: string;
  readonly path?: string;
  readonly resolvedPath?: string;
  readonly protocol?: string;
  readonly query?: string;
  readonly headers?: Record<string, string | string[]>;
  readonly contentType?: string;
  readonly body?: unknown;
  readonly rawBody?: string;
  readonly rawBodyTextValue: string | undefined;
  readonly bodyRecord: Record<string, unknown> | undefined;

  private cachedHeaders?: ReadonlyMap<string, string>;
  private cachedQuery?: URLSearchParams;
  private cachedFormParams?: URLSearchParams;
  private cachedJson?: { value: unknown };
  private cachedIsForm?: boolean;

  constructor(source: IStreamRequestContext) {
    this.method = source.method;
    this.path = source.path;
    this.resolvedPath = source.resolvedPath;
    this.protocol = source.protocol;
    this.query = source.query;
    this.headers = source.headers;
    this.contentType = source.contentType;
    this.body = source.body;
    this.rawBody = source.rawBody;
    this.rawBodyTextValue = rawBodyText(source);
    this.bodyRecord = isRecord(source.body) ? source.body : undefined;
  }

  get headersByName(): ReadonlyMap<string, string> {
    if (!this.cachedHeaders) this.cachedHeaders = buildHeadersByName(this.headers);
    return this.cachedHeaders;
  }

  get queryParams(): URLSearchParams {
    if (!this.cachedQuery) this.cachedQuery = new URLSearchParams(this.query ?? '');
    return this.cachedQuery;
  }

  get isFormContentType(): boolean {
    if (this.cachedIsForm === undefined) {
      const contentType = this.contentType ?? this.headersByName.get('content-type') ?? '';
      this.cachedIsForm = contentType.toLowerCase().includes('application/x-www-form-urlencoded');
    }
    return this.cachedIsForm;
  }

  get formParams(): URLSearchParams | undefined {
    if (this.rawBodyTextValue === undefined) return undefined;
    if (!this.cachedFormParams) {
      this.cachedFormParams = new URLSearchParams(this.rawBodyTextValue);
    }
    return this.cachedFormParams;
  }

  get jsonBody(): unknown {
    if (this.bodyRecord) return this.bodyRecord;
    if (!this.cachedJson) {
      let value: unknown;
      if (this.rawBodyTextValue !== undefined) {
        try {
          value = JSON.parse(this.rawBodyTextValue);
        } catch {
          value = undefined;
        }
      }
      this.cachedJson = { value };
    }
    return this.cachedJson.value;
  }
}

export function isNormalizedRequestContext(
  context: IStreamRequestContext
): context is INormalizedStreamRequestContext {
  return context instanceof NormalizedStreamRequestContext;
}

/**
 * Builds a normalized view of a request context. Derived header, query,
 * form-body, and JSON-body parsing is lazy and memoized per view so repeated
 * filter predicates do not re-parse the same context.
 */
export function normalizeRequestContext(
  context: IStreamRequestContext
): INormalizedStreamRequestContext {
  return isNormalizedRequestContext(context)
    ? context
    : new NormalizedStreamRequestContext(context);
}

interface IRequestContextEntry {
  context: IStreamRequestContext;
  normalized?: INormalizedStreamRequestContext;
}

/**
 * Bounded insertion-ordered cache of recent request contexts keyed by request
 * id. Normalized views are cached alongside entries and evicted with them.
 */
export class RequestContextCache {
  private readonly contexts = new Map<string, IRequestContextEntry>();

  constructor(private readonly maxSize = 1000) {}

  remember(requestId: string, context: IStreamRequestContext): void {
    this.contexts.delete(requestId);
    if (this.contexts.size >= this.maxSize) {
      const oldest = this.contexts.keys().next().value;
      if (oldest !== undefined) this.contexts.delete(oldest);
    }
    this.contexts.set(requestId, { context });
  }

  lookup(requestId: string | undefined): IStreamRequestContext | undefined {
    return requestId === undefined ? undefined : this.contexts.get(requestId)?.context;
  }

  lookupNormalized(requestId: string | undefined): INormalizedStreamRequestContext | undefined {
    if (requestId === undefined) return undefined;
    const entry = this.contexts.get(requestId);
    if (!entry) return undefined;
    if (!entry.normalized) {
      entry.normalized = normalizeRequestContext(entry.context);
    }
    return entry.normalized;
  }

  delete(requestId: string): void {
    this.contexts.delete(requestId);
  }

  clear(): void {
    this.contexts.clear();
  }
}
