import { waitFor } from './async';
import { DEFAULT_TIMEOUTS } from './constants';

export interface SignalRConsumer {
  readonly connectionId: string;
  items(): unknown[];
  waitForItem(predicate: (item: unknown) => boolean, timeoutMs?: number): Promise<unknown>;
  invoke(target: string, args?: unknown[], timeoutMs?: number): Promise<unknown>;
  close(): Promise<void>;
}

interface IInvocationWaiter {
  resolve(result: unknown): void;
  reject(error: Error): void;
}

function parseSignalRFrames(raw: string): Array<Record<string, unknown>> {
  return raw
    .split('\x1e')
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .flatMap((part) => {
      try {
        const parsed: unknown = JSON.parse(part);
        return typeof parsed === 'object' && parsed !== null
          ? [parsed as Record<string, unknown>]
          : [];
      } catch {
        return [];
      }
    });
}

export async function connectSignalRConsumer(
  baseUrl: string,
  hubPath: string,
  streamTarget: string
): Promise<SignalRConsumer> {
  const negotiateResponse = await fetch(`${baseUrl}${hubPath}/negotiate?negotiateVersion=1`, {
    method: 'POST',
  });
  if (!negotiateResponse.ok) {
    throw new Error(`SignalR negotiate failed with status ${negotiateResponse.status}`);
  }
  const negotiate = (await negotiateResponse.json()) as {
    connectionToken?: string;
    connectionId?: string;
  };
  if (!negotiate.connectionToken || !negotiate.connectionId) {
    throw new Error('SignalR negotiate response omitted connection identity');
  }
  const connectionId = negotiate.connectionId;

  const ws = new WebSocket(
    `${baseUrl.replace(/^http/, 'ws')}${hubPath}?id=${encodeURIComponent(negotiate.connectionToken)}`
  );
  await new Promise<void>((resolve, reject) => {
    ws.addEventListener('open', () => resolve());
    ws.addEventListener('error', () =>
      reject(new Error(`Failed to connect to SignalR hub ${hubPath}`))
    );
  });

  const items: unknown[] = [];
  const waiters = new Map<string, IInvocationWaiter>();
  let handshakeResolved = false;
  let resolveHandshake: (() => void) | undefined;
  const handshake = new Promise<void>((resolve) => {
    resolveHandshake = resolve;
  });
  let closed = ws.readyState === WebSocket.CLOSED;
  const closeWaiters = new Set<() => void>();

  const sendFrame = (frame: Record<string, unknown>) => {
    ws.send(`${JSON.stringify(frame)}\x1e`);
  };

  ws.addEventListener('message', (event: unknown) => {
    const data = (event as { data?: unknown }).data;
    if (typeof data !== 'string') return;
    for (const frame of parseSignalRFrames(data)) {
      if (!handshakeResolved && Object.keys(frame).length === 0) {
        handshakeResolved = true;
        resolveHandshake?.();
        continue;
      }
      if (frame.type === 2) {
        items.push(frame.item);
      } else if (frame.type === 3 && typeof frame.invocationId === 'string') {
        const waiter = waiters.get(frame.invocationId);
        if (!waiter) continue;
        waiters.delete(frame.invocationId);
        if (frame.error !== undefined) {
          waiter.reject(new Error(String(frame.error)));
        } else {
          waiter.resolve(frame.result);
        }
      }
    }
  });

  ws.addEventListener('close', () => {
    closed = true;
    for (const notify of closeWaiters) notify();
    closeWaiters.clear();
    for (const [id, waiter] of waiters) {
      waiters.delete(id);
      waiter.reject(new Error('SignalR connection closed'));
    }
  });

  sendFrame({ protocol: 'json', version: 1 });
  await handshake;
  sendFrame({ type: 4, invocationId: 'stream-1', target: streamTarget, arguments: [] });

  let nextInvocation = 0;
  const waitForClose = (timeoutMs = 5000): Promise<void> => {
    if (closed) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        closeWaiters.delete(onClose);
        reject(new Error('Timeout waiting for SignalR close'));
      }, timeoutMs);
      const onClose = () => {
        clearTimeout(timer);
        resolve();
      };
      closeWaiters.add(onClose);
    });
  };

  return {
    connectionId,
    items: () => items,
    waitForItem: (
      predicate: (item: unknown) => boolean,
      timeoutMs: number = DEFAULT_TIMEOUTS.INTEGRATION_TEST
    ) => waitFor(() => items.find(predicate), timeoutMs),
    invoke: async (
      target: string,
      args: unknown[] = [],
      timeoutMs: number = DEFAULT_TIMEOUTS.INTEGRATION_TEST
    ) => {
      nextInvocation += 1;
      const invocationId = `invoke-${nextInvocation}`;
      const completion = new Promise<unknown>((resolve, reject) => {
        waiters.set(invocationId, { resolve, reject });
      });
      sendFrame({ type: 1, invocationId, target, arguments: args });
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          waiters.delete(invocationId);
          reject(new Error(`Timeout waiting for SignalR invocation ${target}`));
        }, timeoutMs);
      });
      try {
        return await Promise.race([completion, timeout]);
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
    },
    close: async () => {
      if (closed) return;
      const closing = waitForClose();
      ws.close();
      await closing;
    },
  };
}
