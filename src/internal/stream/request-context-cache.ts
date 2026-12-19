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

/**
 * Bounded insertion-ordered cache of recent request contexts keyed by request id.
 */
export class RequestContextCache {
  private readonly contexts = new Map<string, IStreamRequestContext>();

  constructor(private readonly maxSize = 1000) {}

  remember(requestId: string, context: IStreamRequestContext): void {
    this.contexts.delete(requestId);
    if (this.contexts.size >= this.maxSize) {
      const oldest = this.contexts.keys().next().value;
      if (oldest !== undefined) this.contexts.delete(oldest);
    }
    this.contexts.set(requestId, context);
  }

  lookup(requestId: string | undefined): IStreamRequestContext | undefined {
    return requestId === undefined ? undefined : this.contexts.get(requestId);
  }

  delete(requestId: string): void {
    this.contexts.delete(requestId);
  }

  clear(): void {
    this.contexts.clear();
  }
}
