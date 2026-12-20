import { assertCallable, assertOptionalCallable } from '../internal/guards';
import { EnvelopeDispatcher } from '../internal/stream/envelope-dispatcher';
import { EnvelopeStreamParser } from '../internal/stream/envelope-parser';
import { buildEventFilters, buildTypeFilters } from '../internal/stream/filter-builders';
import { parseStreamFilters } from '../internal/stream/filter-normalize';
import { buildStreamQuery } from '../internal/stream/filter-query';
import { StreamTransport, toStreamError } from '../internal/stream/stream-transport';
import { type StreamHandler, SubscriptionRegistry } from '../internal/stream/subscription-registry';
import { validateWebSocketUrl } from '../internal/url';
import type {
  IEventEnvelope,
  IManageEnvelope,
  IStreamEnvelopeMap,
  IStreamFilters,
  TStreamDebugLogger,
  TWebSocketFactory,
  Unsubscribe,
} from '../types';

/**
 * One management WebSocket connection serving subscriptions that share the same
 * normalized server filter query. Keeping one connection per filter set lets
 * the server enforce every filter exactly (including channel and correlated
 * request filters) instead of projecting a weaker union across subscriptions.
 */
class StreamConnection {
  private readonly registry = new SubscriptionRegistry();
  private readonly dispatcher: EnvelopeDispatcher;
  private readonly parser: EnvelopeStreamParser;
  private readonly transport: StreamTransport;
  private readonly notifyError: (error: Error) => void;

  constructor(
    url: string,
    query: string | undefined,
    wsFactory: TWebSocketFactory,
    onError?: (error: Error) => void,
    onDebug?: TStreamDebugLogger
  ) {
    this.notifyError = (error: Error) => {
      try {
        onError?.(error);
      } catch {
        // A diagnostic hook must not break dispatch or reconnection.
      }
    };
    this.dispatcher = new EnvelopeDispatcher({
      registry: this.registry,
      notifyError: this.notifyError,
    });
    this.parser = new EnvelopeStreamParser(onDebug);
    this.transport = new StreamTransport({
      url,
      query,
      wsFactory,
      onMessage: (event) => this.handleMessage(event),
      hasSubscribers: () => this.registry.hasSubscribers(),
      onReset: () => this.dispatcher.reset(),
      onError: this.notifyError,
    });
  }

  add(subscription: Parameters<SubscriptionRegistry['add']>[0]): void {
    this.registry.add(subscription);
    this.dispatcher.scheduleSubscribedReplay(subscription);
  }

  remove(subscription: Parameters<SubscriptionRegistry['remove']>[0]): number {
    return this.registry.remove(subscription);
  }

  start(): void {
    this.transport.start();
  }

  dispose(): void {
    try {
      this.registry.clear();
      this.dispatcher.reset();
    } catch {
      // Teardown is best-effort; keep disposing the transport below.
    }
    try {
      this.transport.dispose();
    } catch {
      // Socket teardown failures must not prevent state cleanup.
    }
  }

  private handleMessage(event: unknown): void {
    const envelope = this.parser.parse(event);
    if (!envelope) return;
    if (envelope.type === 'subscribed') {
      this.transport.markSubscribed();
    }
    try {
      this.dispatcher.dispatch(envelope);
    } catch (error) {
      this.notifyError(toStreamError(error));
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
 * query using capped exponential backoff (500ms base, 30s cap; a slow-subscriber
 * 1013 close keeps a 5s minimum floor until a successful open/subscribed frame).
 * Client-side matching is retained as a secondary exactness check.
 *
 * Prefer `MockSDK` subscription methods (`onEvent`, `onType`, `on`); direct
 * construction is low-level and unsupported for most callers. Exported for
 * backward compatibility.
 */
export class ManagementStream {
  private readonly connections = new Map<string, StreamConnection>();
  private readonly url: string;
  private readonly wsFactory: TWebSocketFactory;
  private readonly onError?: (error: Error) => void;
  private readonly onDebug?: TStreamDebugLogger;

  /**
   * Low-level constructor. Prefer `MockSDK.onEvent()` / `MockSDK.onType()` /
   * `MockSDK.on()`; direct construction is low-level and unsupported for most
   * callers.
   */
  constructor(
    url: string,
    wsFactory: TWebSocketFactory,
    onError?: (error: Error) => void,
    onDebug?: TStreamDebugLogger
  ) {
    this.url = validateWebSocketUrl(url);
    this.wsFactory = assertCallable<TWebSocketFactory>(wsFactory, 'Management stream wsFactory');
    this.onError = assertOptionalCallable<(error: Error) => void>(
      onError,
      'Management stream onError'
    );
    this.onDebug = assertOptionalCallable<TStreamDebugLogger>(onDebug, 'Management stream onDebug');
  }

  /**
   * Subscribes with a full filter object. Returns an unsubscribe function.
   */
  subscribe(filters: IStreamFilters, handler: (envelope: IManageEnvelope) => void): Unsubscribe {
    const normalized = parseStreamFilters(filters);

    const query = buildStreamQuery(normalized);
    const key = query ?? '';
    const subscription = { filters: normalized, handler: handler as StreamHandler, active: true };
    let connection = this.connections.get(key);

    if (connection) {
      connection.add(subscription);
    } else {
      connection = new StreamConnection(
        this.url,
        query,
        this.wsFactory,
        this.onError,
        this.onDebug
      );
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
   * Closes every active connection and clears subscriptions. Safe to call
   * repeatedly; new subscriptions open fresh connections afterward. A throwing
   * socket close does not prevent remaining sockets or state cleanup.
   */
  close(): void {
    const connections = [...this.connections.values()];
    this.connections.clear();
    for (const connection of connections) {
      try {
        connection.dispose();
      } catch {
        // Continue closing the remaining connections.
      }
    }
  }

  /**
   * Subscribes to `event` envelopes whose name matches `name` (ANY for all).
   */
  onEventName(name: string, handler: (envelope: IEventEnvelope) => void): Unsubscribe {
    return this.subscribe(buildEventFilters(name || '*'), handler as StreamHandler);
  }

  /**
   * Subscribes to push/consumer/schedule/request/response/example envelopes
   * (and the subscribed control frame), inferring the envelope shape from type.
   */
  onEnvelopeType<K extends keyof IStreamEnvelopeMap>(
    type: K,
    handler: (envelope: IStreamEnvelopeMap[K]) => void
  ): Unsubscribe {
    return this.subscribe(buildTypeFilters(type), handler as StreamHandler);
  }
}
