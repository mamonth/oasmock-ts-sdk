import {
  extractRequestContext,
  extractRequestId,
  matchesStreamFilters,
} from './internal/stream/filter-match';
import {
  type INormalizedStreamFilters,
  normalizeStreamFilters,
  validateStreamFilters,
} from './internal/stream/filter-normalize';
import { buildStreamQuery } from './internal/stream/filter-query';
import {
  type IStreamRequestContext,
  RequestContextCache,
} from './internal/stream/request-context-cache';
import type {
  IEventEnvelope,
  IManageEnvelope,
  IStreamFilters,
  TStreamHostType,
  TWebSocketFactory,
  Unsubscribe,
  WebSocketLike,
} from './types';

type Handler = (envelope: IManageEnvelope) => void;

const RECONNECT_DELAY_MS = 500;
const OVERFLOW_RECONNECT_DELAY_MS = 5000;
const SLOW_SUBSCRIBER_CLOSE_CODE = 1013;
const NORMAL_CLOSE_CODE = 1000;

interface IStreamSubscription {
  filters: INormalizedStreamFilters;
  handler: Handler;
  active: boolean;
  pendingReplay?: symbol;
}

interface ICloseEventLike {
  code?: number;
  reason?: string;
}

function readCloseEvent(event: unknown): ICloseEventLike {
  if (!event || typeof event !== 'object') return {};
  const candidate = event as ICloseEventLike;
  return { code: candidate.code, reason: candidate.reason };
}

function describeClose(close: ICloseEventLike): string {
  const parts = [
    close.code !== undefined ? `code ${close.code}` : undefined,
    close.reason ? `reason: ${close.reason}` : undefined,
  ].filter((part): part is string => part !== undefined);
  return parts.length > 0 ? ` (${parts.join(', ')})` : '';
}

function toStreamError(event: unknown): Error {
  if (event instanceof Error) return event;
  if (!event || typeof event !== 'object') return new Error('Management stream error');

  const candidate = event as {
    error?: unknown;
    message?: unknown;
    code?: unknown;
    reason?: unknown;
  };
  if (candidate.error instanceof Error) return candidate.error;

  const parts = [
    typeof candidate.message === 'string' && candidate.message.length > 0
      ? candidate.message
      : undefined,
    typeof candidate.code === 'number' || typeof candidate.code === 'string'
      ? `code ${candidate.code}`
      : undefined,
    typeof candidate.reason === 'string' && candidate.reason.length > 0
      ? `reason: ${candidate.reason}`
      : undefined,
  ].filter((part): part is string => part !== undefined);
  const suffix = parts.length > 0 ? `: ${parts.join(', ')}` : '';
  return new Error(`Management stream error${suffix}`);
}

function toError(reason: unknown): Error {
  return reason instanceof Error ? reason : new Error(String(reason));
}

/**
 * One management WebSocket connection serving subscriptions that share the same
 * normalized server filter query. Keeping one connection per filter set lets
 * the server enforce every filter exactly (including channel and correlated
 * request filters) instead of projecting a weaker union across subscriptions.
 */
class StreamConnection {
  private readonly subscriptions: IStreamSubscription[] = [];
  private readonly requestContexts = new RequestContextCache();
  private latestSubscribed?: IManageEnvelope;
  private socket?: WebSocketLike;
  private reconnectTimer?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly url: string,
    private readonly query: string | undefined,
    private readonly wsFactory: TWebSocketFactory,
    private readonly onError?: (error: Error) => void
  ) {}

  add(subscription: IStreamSubscription): void {
    subscription.active = true;
    this.subscriptions.push(subscription);
    this.scheduleSubscribedReplay(subscription);
  }

  remove(subscription: IStreamSubscription): number {
    subscription.active = false;
    subscription.pendingReplay = undefined;
    const index = this.subscriptions.indexOf(subscription);
    if (index >= 0) this.subscriptions.splice(index, 1);
    return this.subscriptions.length;
  }

  private scheduleSubscribedReplay(subscription: IStreamSubscription): void {
    const envelope = this.latestSubscribed;
    if (!envelope) return;
    if (!subscription.filters.types?.includes('subscribed')) return;

    const token = Symbol('subscribed-replay');
    subscription.pendingReplay = token;
    queueMicrotask(() => {
      if (subscription.pendingReplay !== token) return;
      subscription.pendingReplay = undefined;
      if (!subscription.active || this.latestSubscribed !== envelope) return;
      this.invokeHandler(subscription, envelope);
    });
  }

  start(): void {
    this.connect();
  }

  dispose(): void {
    this.clearReconnect();
    const socket = this.socket;
    this.socket = undefined;
    this.latestSubscribed = undefined;
    this.requestContexts.clear();
    socket?.close();
  }

  private connect(): void {
    this.latestSubscribed = undefined;
    this.requestContexts.clear();
    const socket = this.wsFactory(this.buildUrl(this.query));
    this.socket = socket;

    try {
      socket.addEventListener('open', () => {});
      socket.addEventListener('message', (event: unknown) => {
        if (this.socket !== socket) return;
        this.dispatch(this.parse(event));
      });
      socket.addEventListener('close', (event: unknown) => {
        this.handleClose(socket, event);
      });
      socket.addEventListener('error', (event: unknown) => {
        if (this.socket !== socket || this.subscriptions.length === 0) return;
        this.notifyError(toStreamError(event));
      });
    } catch (error) {
      this.socket = undefined;
      socket.close();
      throw error;
    }
  }

  private handleClose(socket: WebSocketLike, event: unknown): void {
    if (this.socket !== socket) return;
    this.socket = undefined;
    this.latestSubscribed = undefined;
    this.requestContexts.clear();
    if (this.subscriptions.length === 0) return;

    const close = readCloseEvent(event);
    if (close.code === SLOW_SUBSCRIBER_CLOSE_CODE) {
      this.notifyError(
        new Error(`Management stream closed: slow subscriber${describeClose(close)}`)
      );
      this.scheduleReconnect(OVERFLOW_RECONNECT_DELAY_MS);
      return;
    }
    if (close.code !== NORMAL_CLOSE_CODE) {
      this.notifyError(new Error(`Management stream closed unexpectedly${describeClose(close)}`));
    }
    this.scheduleReconnect(RECONNECT_DELAY_MS);
  }

  private buildUrl(query: string | undefined): string {
    return query === undefined ? this.url : `${this.url}?${query}`;
  }

  /**
   * Reconnects after an unexpected close while subscriptions remain.
   */
  private scheduleReconnect(delayMs: number): void {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      if (this.subscriptions.length === 0 || this.socket) return;
      try {
        this.connect();
      } catch (error) {
        this.notifyError(toError(error));
        this.scheduleReconnect(RECONNECT_DELAY_MS);
      }
    }, delayMs);
  }

  private clearReconnect(): void {
    if (!this.reconnectTimer) return;
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = undefined;
  }

  private notifyError(error: Error): void {
    try {
      this.onError?.(error);
    } catch {
      // A diagnostic hook must not break dispatch or reconnection.
    }
  }

  private parse(event: unknown): IManageEnvelope | undefined {
    const data = (event as { data?: unknown } | null)?.data;
    if (typeof data !== 'string') return undefined;
    try {
      return JSON.parse(data) as IManageEnvelope;
    } catch {
      return undefined;
    }
  }

  private dispatch(envelope: IManageEnvelope | undefined): void {
    if (!envelope) return;

    const requestId = extractRequestId(envelope);
    const context = extractRequestContext(envelope);
    if (requestId !== undefined && context !== undefined) {
      this.requestContexts.remember(requestId, context);
    }

    const lookup = (id: string | undefined): IStreamRequestContext | undefined =>
      this.requestContexts.lookup(id);

    try {
      const subscriptions = [...this.subscriptions];
      if (envelope.type === 'subscribed') {
        for (const subscription of subscriptions) {
          if (!subscription.active) continue;
          if (!subscription.filters.types?.includes('subscribed')) continue;
          subscription.pendingReplay = undefined;
          this.invokeHandler(subscription, envelope);
        }
        this.latestSubscribed = envelope;
        return;
      }

      for (const subscription of subscriptions) {
        if (!subscription.active) continue;
        if (matchesStreamFilters(subscription.filters, envelope, lookup)) {
          this.invokeHandler(subscription, envelope);
        }
      }
    } finally {
      if (envelope.type === 'response' && requestId !== undefined) {
        this.requestContexts.delete(requestId);
      }
    }
  }

  private invokeHandler(subscription: IStreamSubscription, envelope: IManageEnvelope): void {
    try {
      subscription.handler(envelope);
    } catch (error) {
      this.notifyError(toError(error));
    }
  }
}

/**
 * Lazily connected management live event stream (GET /_mock/stream).
 *
 * Each distinct normalized filter set uses its own WebSocket connection, opened
 * on the first subscription for that filter set and closed when its last
 * subscriber unsubscribes. Subscriptions with the same server query share a
 * connection; an unexpected close reconnects with that connection's filter
 * query. Client-side matching is retained as a secondary exactness check.
 */
export class ManagementStream {
  private readonly connections = new Map<string, StreamConnection>();

  constructor(
    private readonly url: string,
    private readonly wsFactory: TWebSocketFactory,
    private readonly onError?: (error: Error) => void
  ) {}

  /**
   * Subscribes with a full filter object. Returns an unsubscribe function.
   */
  subscribe(filters: IStreamFilters, handler: Handler): Unsubscribe {
    const normalized = normalizeStreamFilters(filters);
    validateStreamFilters(normalized);

    const query = buildStreamQuery(normalized);
    const key = query ?? '';
    const subscription: IStreamSubscription = { filters: normalized, handler, active: true };
    let connection = this.connections.get(key);

    if (connection) {
      connection.add(subscription);
    } else {
      connection = new StreamConnection(this.url, query, this.wsFactory, this.onError);
      connection.add(subscription);
      try {
        connection.start();
      } catch (error) {
        connection.dispose();
        throw error;
      }
      this.connections.set(key, connection);
    }

    let active = true;
    return () => {
      if (!active) return;
      active = false;
      const remaining = connection.remove(subscription);
      if (remaining > 0) return;
      connection.dispose();
      if (this.connections.get(key) === connection) {
        this.connections.delete(key);
      }
    };
  }

  /**
   * Subscribes to `event` envelopes whose name matches `name` (ANY for all).
   */
  onEventName(name: string, handler: (envelope: IEventEnvelope) => void): Unsubscribe {
    const normalized = name || '*';
    return this.subscribe({ events: [normalized], types: ['event'] }, handler as Handler);
  }

  /**
   * Subscribes to push/consumer/schedule/request/response/example envelopes.
   */
  onEnvelopeType(type: TStreamHostType, handler: Handler): Unsubscribe {
    return this.subscribe({ types: [type] }, handler);
  }
}
