import { DEFAULT_TIMEOUTS } from './constants';

export interface AsyncTestConsumer {
  /** All messages received so far, parsed as JSON. */
  messages(): unknown[];
  /** Waits until a message matches the predicate, returning it. */
  waitForMessage(predicate: (message: unknown) => boolean, timeoutMs?: number): Promise<unknown>;
  /** Sends a JSON frame from the consumer to the server. */
  send(payload: unknown): void;
  /** Resolves when the socket is closed (e.g. after a force-disconnect). */
  waitForClose(timeoutMs?: number): Promise<void>;
  close(): void;
}

/**
 * Connects a WebSocket consumer to an AsyncAPI channel and collects messages.
 * Uses the Node built-in WebSocket (Node 22+).
 */
export async function connectAsyncConsumer(
  baseUrl: string,
  channel: string
): Promise<AsyncTestConsumer> {
  const ws = new WebSocket(`${baseUrl.replace(/^http/, 'ws')}${channel}`);
  await new Promise<void>((resolve, reject) => {
    ws.addEventListener('open', () => resolve());
    ws.addEventListener('error', () => reject(new Error(`Failed to connect to ${channel}`)));
  });

  const messages: unknown[] = [];
  ws.addEventListener('message', (event: unknown) => {
    const data = (event as { data?: unknown }).data;
    if (typeof data === 'string') {
      messages.push(JSON.parse(data));
    }
  });

  const waitForMessage = (
    predicate: (message: unknown) => boolean,
    timeoutMs = DEFAULT_TIMEOUTS.INTEGRATION_TEST
  ): Promise<unknown> => {
    const started = Date.now();
    return new Promise((resolve, reject) => {
      const poll = () => {
        const match = messages.find(predicate);
        if (match !== undefined) {
          resolve(match);
          return;
        }
        if (Date.now() - started > timeoutMs) {
          reject(new Error('Timeout waiting for async message'));
          return;
        }
        setTimeout(poll, 20);
      };
      poll();
    });
  };

  const waitForClose = (timeoutMs = 5000): Promise<void> =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timeout waiting for close')), timeoutMs);
      ws.addEventListener('close', () => {
        clearTimeout(timer);
        resolve();
      });
    });

  return {
    messages: () => messages,
    waitForMessage,
    send: (payload: unknown) => ws.send(JSON.stringify(payload)),
    waitForClose,
    close: () => ws.close(),
  };
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Polls a synchronously or asynchronously evaluated condition until it returns
 * a non-undefined value, or throws after the timeout elapses.
 */
async function waitFor<T>(
  poll: () => T | undefined | Promise<T | undefined>,
  timeoutMs = DEFAULT_TIMEOUTS.INTEGRATION_TEST
): Promise<T> {
  const started = Date.now();
  while (true) {
    const value = await poll();
    if (value !== undefined) return value;
    if (Date.now() - started > timeoutMs) {
      throw new Error('Timeout waiting for async condition');
    }
    await sleep(20);
  }
}

/**
 * Observes a condition for a bounded window and fails early if it is violated.
 * Used for negative async assertions (e.g. verifying delivery stopped) where a
 * quiet observation window is required.
 */
async function expectNoViolation(
  violated: () => boolean,
  message: string,
  windowMs = 250
): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < windowMs) {
    if (violated()) throw new Error(message);
    await sleep(20);
  }
  if (violated()) throw new Error(message);
}

export { expectNoViolation, sleep, waitFor };
