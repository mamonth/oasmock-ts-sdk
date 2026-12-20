/*
Scenario: Isolated example cleanup per SDK scope
Given a running OASMock server shared by multiple scopes
When each scope tracks and clears its own examples
Then only the cleared scope's examples are removed from the server

Related spec scenarios: scope cleanup
*/

import { MockSDK, OASMockApiError } from 'oasmock-sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectNonEmptyString } from './_shared/assertions';
import { connectAsyncConsumer, expectNoViolation, waitFor } from './_shared/async';
import {
  ASYNC_TEST_CHANNELS,
  DEFAULT_TIMEOUTS,
  SERVER_ERRORS,
  TEST_API_PATHS,
  TEST_CONSTANTS,
  TEST_PREFIXES,
} from './_shared/constants';
import { startOASMockServer } from './_shared/fixtures';
import { createTrackingWsFactory } from './_shared/websocket';

const CHANNEL = ASYNC_TEST_CHANNELS.UPDATES;

async function getJson(baseUrl: string, path: string): Promise<unknown> {
  const response = await fetch(`${baseUrl}${path}`);
  return response.json();
}

describe('Scope cleanup integration', () => {
  let server: Awaited<ReturnType<typeof startOASMockServer>>;
  let sdk: MockSDK;

  beforeAll(async () => {
    server = await startOASMockServer();
    sdk = new MockSDK(server.baseUrl);
  }, DEFAULT_TIMEOUTS.SERVER_START);

  afterAll(async () => {
    if (server) {
      await server.stop();
    }
  }, DEFAULT_TIMEOUTS.SERVER_STOP);

  /*
  Scenario: Clearing one scope leaves sibling examples intact
  Given two scopes with examples on different query conditions
  When the first scope is cleared
  Then only its example disappears and the sibling mock still responds
  */
  it('should clear only the scope that owns the example', async () => {
    const first = sdk.createScope();
    const second = sdk.createScope();

    try {
      await first
        .onRequest(TEST_API_PATHS.PING)
        .withSearchParams({ scope: 'first' })
        .respondWith({ body: { message: 'first' } });
      await second
        .onRequest(TEST_API_PATHS.PING)
        .withSearchParams({ scope: 'second' })
        .respondWith({ body: { message: 'second' } });

      const result = await first.clearExamples();

      expect(result).toEqual({ deleted: [expect.any(String)] });
      expect(first.exampleIds.size).toBe(0);
      expect(second.exampleIds.size).toBe(1);
      expect(await getJson(server.baseUrl, `${TEST_API_PATHS.PING}?scope=first`)).toEqual(
        SERVER_ERRORS.NO_EXAMPLE_AVAILABLE
      );
      expect(await getJson(server.baseUrl, `${TEST_API_PATHS.PING}?scope=second`)).toEqual({
        message: 'second',
      });

      await second.clearExamples();
      expect(await getJson(server.baseUrl, `${TEST_API_PATHS.PING}?scope=second`)).toEqual(
        SERVER_ERRORS.NO_EXAMPLE_AVAILABLE
      );
    } finally {
      await first.clearExamples();
      await second.clearExamples();
    }
  });

  /*
  Scenario: Treating an already-deleted example as cleaned up
  Given an example that was deleted directly
  When its ID is re-added to the ledger and the scope is cleared
  Then cleanup succeeds through the 404 idempotency path
  */
  it('should treat an already-deleted example as cleaned up', async () => {
    const scope = sdk.createScope();

    try {
      const id = await scope.onRequest(TEST_API_PATHS.PING).respondWith({
        body: { message: 'once' },
      });
      expectNonEmptyString(id);

      await scope.deleteExample(id);
      scope.exampleIds.add(id);

      const result = await scope.clearExamples();

      expect(result).toEqual({ deleted: [id] });
      expect(scope.exampleIds.size).toBe(0);
    } finally {
      await scope.clearExamples();
    }
  });

  /*
  Scenario: Local ledger mutations do not touch the server
  Given an example registered through a scope
  When its ID is removed from the ledger locally
  Then cleanup sends no requests and the mock keeps responding
  */
  it('should keep server examples when the ledger is mutated locally', async () => {
    const scope = sdk.createScope();
    let id: string | undefined;

    try {
      id = await scope
        .onRequest(TEST_API_PATHS.PING)
        .withSearchParams({ scope: 'sticky' })
        .respondWith({ body: { message: 'sticky' } });
      expectNonEmptyString(id);

      expect(scope.exampleIds.remove(id)).toBe(true);
      const result = await scope.clearExamples();

      expect(result).toEqual({ deleted: [] });
      expect(await getJson(server.baseUrl, `${TEST_API_PATHS.PING}?scope=sticky`)).toEqual({
        message: 'sticky',
      });

      scope.exampleIds.add(id);
      await scope.clearExamples();
      expect(await getJson(server.baseUrl, `${TEST_API_PATHS.PING}?scope=sticky`)).toEqual(
        SERVER_ERRORS.NO_EXAMPLE_AVAILABLE
      );
    } finally {
      if (id && scope.exampleIds.has(id)) {
        await scope.clearExamples();
      }
    }
  });

  /*
  Scenario: Running a scenario in a tracked scope and cleaning up after it
  Given a root SDK constructed with example tracking disabled and a tracking wsFactory
  When runInScope executes a scenario that registers an example and opens a management subscription
  Then the scenario result is returned, the example is removed, and the scoped stream is closed
  */
  it('should run a scenario in scope and clean up examples and streams', async () => {
    const { wsFactory, sockets } = createTrackingWsFactory();
    const root = new MockSDK(server.baseUrl, { trackExamples: false, wsFactory });
    let resolveReady: (() => void) | undefined;
    const subscribed = new Promise<void>((resolve) => {
      resolveReady = resolve;
    });

    const result = await root.runInScope(async (scope) => {
      const id = await scope
        .onRequest(TEST_API_PATHS.PING)
        .withSearchParams({ scope: 'run-in-scope' })
        .respondWith({ body: { message: 'scoped' } });
      expectNonEmptyString(id);
      expect(scope.exampleIds.has(id)).toBe(true);
      expect(await getJson(server.baseUrl, `${TEST_API_PATHS.PING}?scope=run-in-scope`)).toEqual({
        message: 'scoped',
      });

      scope.onType('subscribed', () => resolveReady?.());
      await subscribed;
      return 'scenario result';
    });

    expect(result).toBe('scenario result');
    expect(await getJson(server.baseUrl, `${TEST_API_PATHS.PING}?scope=run-in-scope`)).toEqual(
      SERVER_ERRORS.NO_EXAMPLE_AVAILABLE
    );
    await waitFor(() =>
      sockets[0] && sockets[0].readyState !== WebSocket.OPEN ? true : undefined
    );
    root.dispose();
  });

  /*
  Scenario: Retrying failed example cleanup
  Given an SDK whose delete requests fail and one tracked example
  When clearExamples fails
  Then it rejects with an AggregateError naming the example, retains the ID, and a retry deletes it
  */
  it('should keep failed example IDs tracked and allow retry', async () => {
    let failDeletes = true;
    const failingFetch: typeof fetch = (input, init) => {
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      if (failDeletes && method === 'DELETE') {
        return Promise.resolve(
          new Response(JSON.stringify({ error: 'delete failed' }), {
            status: 500,
            headers: { 'content-type': 'application/json' },
          })
        );
      }
      return fetch(input, init);
    };
    const failingSdk = new MockSDK(server.baseUrl, { fetch: failingFetch });
    const id = await failingSdk
      .onRequest(TEST_API_PATHS.PING)
      .withSearchParams({ scope: 'cleanup-failure' })
      .respondWith({ body: { message: 'failure' } });
    expectNonEmptyString(id);

    try {
      const failure = await failingSdk.clearExamples().catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(AggregateError);
      const errors = (failure as AggregateError).errors;
      expect(errors).toHaveLength(1);
      expect(errors[0]).toBeInstanceOf(OASMockApiError);
      expect(errors[0]).toMatchObject({ exampleId: id, status: 500 });
      expect(failingSdk.exampleIds.has(id)).toBe(true);

      failDeletes = false;
      expect(await failingSdk.clearExamples()).toEqual({ deleted: [id] });
      expect(failingSdk.exampleIds.size).toBe(0);
      expect(await getJson(server.baseUrl, `${TEST_API_PATHS.PING}?scope=cleanup-failure`)).toEqual(
        SERVER_ERRORS.NO_EXAMPLE_AVAILABLE
      );
    } finally {
      if (failingSdk.exampleIds.has(id)) {
        failDeletes = false;
        await failingSdk.clearExamples();
      }
    }
  });

  /*
  Scenario: Timing out a hung example deletion
  Given an SDK whose delete transport never settles
  When clearExamples runs with a short timeout
  Then it rejects with an AggregateError naming the example and retains the ID
  */
  it('should time out a hung delete and keep the example tracked', async () => {
    const hangingFetch: typeof fetch = (input, init) => {
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      if (method === 'DELETE') {
        return new Promise<Response>(() => {});
      }
      return fetch(input, init);
    };
    const hangingSdk = new MockSDK(server.baseUrl, { fetch: hangingFetch });
    const id = await hangingSdk
      .onRequest(TEST_API_PATHS.PING)
      .withSearchParams({ scope: 'cleanup-timeout' })
      .respondWith({ body: { message: 'timeout' } });
    expectNonEmptyString(id);

    try {
      const started = Date.now();
      const failure = await hangingSdk
        .clearExamples({ timeout: '25ms' })
        .catch((error: unknown) => error);
      expect(Date.now() - started).toBeLessThan(1000);
      expect(failure).toBeInstanceOf(AggregateError);
      const errors = (failure as AggregateError).errors;
      expect(errors).toHaveLength(1);
      expect(errors[0]).toBeInstanceOf(OASMockApiError);
      expect(errors[0]).toMatchObject({ exampleId: id });
      expect((errors[0] as OASMockApiError).message).toContain('timed out');
      expect(hangingSdk.exampleIds.has(id)).toBe(true);
    } finally {
      await new MockSDK(server.baseUrl).deleteExample(id);
    }
  });
});

describe('Scope cleanup of async examples', () => {
  let server: Awaited<ReturnType<typeof startOASMockServer>>;
  let sdk: MockSDK;

  beforeAll(async () => {
    server = await startOASMockServer({
      apiSpec: TEST_CONSTANTS.ASYNC_API_SPEC_PATH,
      prefix: TEST_PREFIXES.ASYNC,
    });
    sdk = new MockSDK(server.baseUrl);
  }, DEFAULT_TIMEOUTS.SERVER_START);

  afterAll(async () => {
    if (server) {
      await server.stop();
    }
  }, DEFAULT_TIMEOUTS.SERVER_STOP);

  /*
  Scenario: Clearing a scope stops its interval delivery
  Given a scope with an interval example
  When the scope is cleared
  Then periodic deliveries stop
  */
  it('should stop interval delivery on clearExamples', async () => {
    const consumer = await connectAsyncConsumer(server.baseUrl, CHANNEL);
    const scope = sdk.createScope();

    try {
      const id = await scope
        .asyncChannel(CHANNEL)
        .onInterval('250ms')
        .push({ tick: 'scope' }, { ttl: '30s' });
      expectNonEmptyString(id);

      await consumer.waitForMessage((m) => (m as { tick?: string }).tick === 'scope');
      expect(consumer.messages()).toHaveLength(1);

      const result = await scope.clearExamples();

      expect(result).toEqual({ deleted: [id] });
      expect(scope.exampleIds.size).toBe(0);
      await expectNoViolation(
        () => consumer.messages().length > 1,
        'Interval delivery continued after clearExamples',
        350
      );
      expect(consumer.messages()).toHaveLength(1);
    } finally {
      await scope.clearExamples();
      await consumer.close();
    }
  });
});
