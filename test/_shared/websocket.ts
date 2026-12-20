import type { TWebSocketFactory, WebSocketLike } from 'oasmock-sdk';

export interface TrackingWsFactory {
  wsFactory: TWebSocketFactory;
  sockets: WebSocket[];
  urls: string[];
}

export function createTrackingWsFactory(): TrackingWsFactory {
  const sockets: WebSocket[] = [];
  const urls: string[] = [];
  return {
    urls,
    sockets,
    wsFactory: (url: string): WebSocketLike => {
      urls.push(url);
      const socket = new WebSocket(url);
      sockets.push(socket);
      return socket as unknown as WebSocketLike;
    },
  };
}

export interface ControllableWsHandle {
  url: string;
  raw: WebSocket;
  emitClose(event?: { code?: number; reason?: string }): void;
}

export interface ControllableWsFactory {
  wsFactory: TWebSocketFactory;
  handles: ControllableWsHandle[];
  urls: string[];
}

export function createControllableWsFactory(): ControllableWsFactory {
  const handles: ControllableWsHandle[] = [];
  const urls: string[] = [];
  const wsFactory = (url: string): WebSocketLike => {
    urls.push(url);
    const raw = new WebSocket(url);
    const closeListeners = new Set<(event: unknown) => void>();
    let closeEmitted = false;
    const wrapper: WebSocketLike = {
      addEventListener(type, listener) {
        if (type === 'close') {
          closeListeners.add(listener);
        }
        raw.addEventListener(type, (event) => listener(event));
      },
      close(code, reason) {
        raw.close(code, reason);
      },
    };
    handles.push({
      url,
      raw,
      emitClose(event = { code: 4000, reason: 'simulated close' }) {
        if (closeEmitted) return;
        closeEmitted = true;
        for (const listener of closeListeners) {
          listener(event);
        }
      },
    });
    return wrapper;
  };
  return { wsFactory, handles, urls };
}
