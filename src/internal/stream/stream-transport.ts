import { toError } from '../../errors';
import type { TWebSocketFactory, WebSocketLike } from '../../types';
import { NORMAL_CLOSE_CODE, ReconnectPolicy, SLOW_SUBSCRIBER_CLOSE_CODE } from './reconnect-policy';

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

export function toStreamError(event: unknown): Error {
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

export interface IStreamTransportOptions {
  readonly url: string;
  readonly query: string | undefined;
  readonly wsFactory: TWebSocketFactory;
  readonly onMessage: (event: unknown) => void;
  readonly hasSubscribers: () => boolean;
  readonly onReset?: () => void;
  readonly onError?: (error: Error) => void;
}

/**
 * Owns one WebSocket, its close handling, reconnect timer, and exponential
 * reconnect policy. A throwing socket.close() during teardown is contained so
 * callers can reliably clear their own maps/subscriptions afterward.
 */
export class StreamTransport {
  private readonly policy = new ReconnectPolicy();
  private socket?: WebSocketLike;
  private reconnectTimer?: ReturnType<typeof setTimeout>;

  constructor(private readonly options: IStreamTransportOptions) {}

  start(): void {
    this.connect();
  }

  markSubscribed(): void {
    this.policy.reset();
  }

  dispose(): void {
    this.clearReconnect();
    const socket = this.socket;
    this.socket = undefined;
    this.policy.reset();
    if (!socket) return;
    try {
      socket.close();
    } catch {
      // Socket teardown must not leak other connections or skip cleanup.
    }
  }

  private buildUrl(): string {
    return this.options.query === undefined
      ? this.options.url
      : `${this.options.url}?${this.options.query}`;
  }

  private connect(): void {
    this.options.onReset?.();
    const socket = this.options.wsFactory(this.buildUrl());
    this.socket = socket;

    try {
      socket.addEventListener('open', () => {
        if (this.socket !== socket) return;
        this.policy.reset();
      });
      socket.addEventListener('message', (event: unknown) => {
        if (this.socket !== socket) return;
        this.options.onMessage(event);
      });
      socket.addEventListener('close', (event: unknown) => {
        this.handleClose(socket, event);
      });
      socket.addEventListener('error', (event: unknown) => {
        if (this.socket !== socket || !this.options.hasSubscribers()) return;
        this.notifyError(toStreamError(event));
      });
    } catch (error) {
      this.socket = undefined;
      try {
        socket.close();
      } catch {
        // Preserve the original listener-registration error.
      }
      throw error;
    }
  }

  private handleClose(socket: WebSocketLike, event: unknown): void {
    if (this.socket !== socket) return;
    this.socket = undefined;
    this.options.onReset?.();
    if (!this.options.hasSubscribers()) return;

    const close = readCloseEvent(event);
    if (close.code === SLOW_SUBSCRIBER_CLOSE_CODE) {
      this.notifyError(
        new Error(`Management stream closed: slow subscriber${describeClose(close)}`)
      );
      this.scheduleReconnect(this.policy.nextDelay(close.code));
      return;
    }
    if (close.code !== NORMAL_CLOSE_CODE) {
      this.notifyError(new Error(`Management stream closed unexpectedly${describeClose(close)}`));
    }
    this.scheduleReconnect(this.policy.nextDelay(close.code));
  }

  private scheduleReconnect(delayMs: number): void {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      if (!this.options.hasSubscribers() || this.socket) return;
      try {
        this.connect();
      } catch (error) {
        this.notifyError(toError(error));
        this.scheduleReconnect(this.policy.nextDelay());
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
      this.options.onError?.(error);
    } catch {
      // A diagnostic hook must not break dispatch or reconnection.
    }
  }
}
