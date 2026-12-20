/*
Scenario: Async (AsyncAPI) management API integration
Given a running OASMock server with an AsyncAPI schema under a prefix
When the SDK drives channel pushes, event/interval examples, consumers, and the stream
Then consumers receive delivered messages and the SDK observes server state

Related spec scenarios: RS.SDK.4 (async examples), RS.SDK.5 (consumers), RS.SDK.6 (stream)
*/

import { MockSDK, SDKEvent } from 'oasmock-sdk';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { expectNonEmptyString } from './_shared/assertions';
import {
  connectAsyncConsumer,
  disconnectAllConsumers,
  expectNoViolation,
  waitFor,
  waitForSingleConsumer,
  withAsyncConsumer,
} from './_shared/async';
import {
  ASYNC_TEST_CHANNELS,
  DEFAULT_TIMEOUTS,
  SIGNALR_TEST,
  TEST_CONSTANTS,
  TEST_PREFIXES,
} from './_shared/constants';
import { startOASMockServer } from './_shared/fixtures';
import { connectSignalRConsumer } from './_shared/signalr';

const CHANNEL = ASYNC_TEST_CHANNELS.UPDATES;
const OTHER_CHANNEL = ASYNC_TEST_CHANNELS.NOTIFICATIONS;

describe('Async API Integration', () => {
  let server: Awaited<ReturnType<typeof startOASMockServer>>;
  let root: MockSDK;
  let sdk: MockSDK;

  beforeAll(async () => {
    server = await startOASMockServer({
      apiSpec: TEST_CONSTANTS.ASYNC_API_SPEC_PATH,
      prefix: TEST_PREFIXES.ASYNC,
    });
    root = new MockSDK(server.baseUrl);
  }, DEFAULT_TIMEOUTS.SERVER_START);

  beforeEach(async () => {
    await disconnectAllConsumers(root);
    sdk = root.createScope();
  });

  afterEach(async () => {
    try {
      await sdk.clearExamples();
    } finally {
      sdk.close();
      await disconnectAllConsumers(root);
    }
  });

  afterAll(async () => {
    if (server) {
      await server.stop();
    }
  }, DEFAULT_TIMEOUTS.SERVER_STOP);

  /*
  Scenario: Instant broadcast push
  Given a connected consumer on the channel
  When the SDK pushes a broadcast message
  Then the consumer receives it
  */
  it('should push an instant broadcast message', async () => {
    await withAsyncConsumer(server.baseUrl, CHANNEL, async (consumer) => {
      await sdk.asyncChannel(CHANNEL).push({ kind: 'instant' });

      const message = await consumer.waitForMessage(
        (m) => (m as { kind?: string }).kind === 'instant'
      );
      expect(message).toEqual({ kind: 'instant' });
    });
  });

  /*
  Scenario: Event-driven example delivery
  Given a consumer and a registered event example
  When fireEvent fires the matching event
  Then the consumer receives the templated payload
  */
  it('should deliver an event-driven example after fireEvent', async () => {
    await withAsyncConsumer(server.baseUrl, CHANNEL, async (consumer) => {
      const id = await sdk
        .asyncChannel(CHANNEL)
        .onEvent('order.created')
        .push({ userName: '{$event.userName}' });
      expectNonEmptyString(id);

      await sdk.fireEvent('order.created', { payload: { userName: 'alice' } });

      const message = await consumer.waitForMessage(
        (m) => (m as { userName?: string }).userName === 'alice'
      );
      expect(message).toEqual({ userName: 'alice' });
      await sdk.deleteExample(id);
    });
  });

  /*
  Scenario: Delayed event example
  Given a consumer and a pushOnce example with delay
  When the event fires
  Then the payload is delivered after the delay
  */
  it('should deliver a delayed event example', async () => {
    await withAsyncConsumer(server.baseUrl, CHANNEL, async (consumer) => {
      const id = await sdk.asyncChannel(CHANNEL).onEvent('notice').withDelay('50ms').pushOnce({
        note: 'delayed',
      });
      expectNonEmptyString(id);

      await sdk.fireEvent('notice', { payload: {} });

      const message = await consumer.waitForMessage(
        (m) => (m as { note?: string }).note === 'delayed'
      );
      expect(message).toEqual({ note: 'delayed' });
      await sdk.deleteExample(id);
    });
  });

  /*
  Scenario: Interval example and cancellation
  Given a consumer and a registered interval example
  When the example is deleted
  Then the periodic delivery stops
  */
  it('should stop interval delivery on deleteExample', async () => {
    await withAsyncConsumer(server.baseUrl, CHANNEL, async (consumer) => {
      const id = await sdk
        .asyncChannel(CHANNEL)
        .onInterval('250ms')
        .push({ tick: 't' }, { ttl: '30s' });
      expectNonEmptyString(id);

      await consumer.waitForMessage((m) => (m as { tick?: string }).tick === 't');
      expect(consumer.messages()).toHaveLength(1);

      await sdk.deleteExample(id);
      await expectNoViolation(
        () => consumer.messages().length > 1,
        'Interval delivery continued after deleteExample',
        350
      );
      expect(consumer.messages()).toHaveLength(1);
    });
  });

  /*
  Scenario: Consumer listing and targeted actions
  Given a connected consumer
  When the SDK lists consumers and pushes to one of them
  Then the targeted consumer receives the message
  */
  it('should list consumers and push to one of them', async () => {
    await withAsyncConsumer(server.baseUrl, CHANNEL, async (consumer) => {
      const target = await waitForSingleConsumer(() => sdk.asyncChannel(CHANNEL).getConsumerList());
      expectNonEmptyString(target.connectionId);

      await target.push({ dm: true });

      const message = await consumer.waitForMessage((m) => (m as { dm?: boolean }).dm === true);
      expect(message).toEqual({ dm: true });
    });
  });

  /*
  Scenario: Force-disconnecting a consumer
  Given a connected consumer
  When its disconnect({abrupt:true}) is invoked
  Then the consumer leaves the connection list
  */
  it('should force-disconnect a consumer', async () => {
    await withAsyncConsumer(server.baseUrl, CHANNEL, async (consumer) => {
      const target = await waitForSingleConsumer(() => sdk.getConsumerList(CHANNEL));

      await target.disconnect({ abrupt: true });

      await waitFor(async () => {
        const remaining = await sdk.getConsumerList(CHANNEL);
        return remaining.length === 0 ? true : undefined;
      });
      await consumer.waitForClose();
    });
  });

  /*
  Scenario: Pushing to a channel and disconnecting a consumer through SDK methods
  Given one connected consumer
  When the SDK pushes a targeted message and disconnects the consumer
  Then the consumer receives the message, its socket closes, and it leaves the list
  */
  it('should push to a channel and disconnect a consumer via SDK methods', async () => {
    await withAsyncConsumer(server.baseUrl, CHANNEL, async (consumer) => {
      const target = await waitForSingleConsumer(() => sdk.getConsumerList(CHANNEL));
      expectNonEmptyString(target.connectionId);

      await sdk.pushToChannel(CHANNEL, {
        connectionId: target.connectionId,
        payload: { dm: 'sdk' },
      });
      expect(await consumer.waitForMessage((m) => (m as { dm?: string }).dm === 'sdk')).toEqual({
        dm: 'sdk',
      });

      await sdk.disconnectConsumer(target.connectionId, { code: 4001, reason: 'done' });
      await consumer.waitForClose();
      await waitFor(async () => {
        const remaining = await sdk.getConsumerList(CHANNEL);
        return remaining.length === 0 ? true : undefined;
      });
    });
  });

  /*
  Scenario: Streaming event envelopes
  Given the management stream subscribed to a fired event name
  When fireEvent fires that event
  Then an event envelope with that name is received
  */
  it('should stream event envelopes via sdk.on', async () => {
    const envelopes: Array<{ type: string; event?: { name?: string } }> = [];
    let resolveReady: (() => void) | undefined;
    const ready = new Promise<void>((resolve) => {
      resolveReady = resolve;
    });
    const off = sdk.on('order.fired', (e) => envelopes.push(e));
    const offReady = sdk.on(
      { types: ['event', 'subscribed'], events: ['order.fired'] },
      (envelope) => {
        if (envelope.type === 'subscribed') resolveReady?.();
      }
    );
    await ready;

    await sdk.fireEvent('order.fired', { payload: { z: 1 } });

    const envelope = await waitFor(() => envelopes[0]);
    expect(envelope.type).toBe('event');
    expect(envelope.event?.name).toBe('order.fired');
    offReady();
    off();
  });

  /*
  Scenario: Streaming consumer lifecycle envelopes
  Given the management stream subscribed to consumer envelopes
  When a consumer connects
  Then a consumer envelope with the connected action is received
  */
  it('should stream consumer envelopes via sdk.on', async () => {
    const envelopes: Array<{ type: string; consumer?: { action?: string } }> = [];
    let resolveReady: (() => void) | undefined;
    const ready = new Promise<void>((resolve) => {
      resolveReady = resolve;
    });
    const off = sdk.on({ types: ['consumer', 'subscribed'] }, (envelope) => {
      if (envelope.type === 'subscribed') resolveReady?.();
      else envelopes.push(envelope);
    });
    await ready;

    await withAsyncConsumer(server.baseUrl, CHANNEL, async () => {
      const envelope = await waitFor(() => envelopes[0]);
      expect(envelope?.type).toBe('consumer');
      expect(envelope?.consumer?.action).toBe('connected');
    });
    off();
  });

  /*
  Scenario: Rejecting reply-only conditions on wildcard event examples
  Given a wildcard event builder with only reply-context conditions
  When push is called
  Then it rejects with the event-context requirement before touching server state
  */
  it('should reject reply-only conditions on wildcard event builders', async () => {
    await expect(
      sdk
        .asyncChannel(CHANNEL)
        .onEvent(SDKEvent.ANY)
        .withConditions({ '{$message.payload.kind}': 'ping' })
        .push({})
    ).rejects.toThrow('Event examples require an event-context condition');
  });

  /*
  Scenario: Treating an empty event selector as a wildcard end-to-end
  Given a management stream subscribed with an empty event selector
  When fireEvent fires an arbitrary event
  Then the subscription receives the event envelope
  */
  it('should treat an empty event selector as wildcard end-to-end', async () => {
    const envelopes: Array<{ type: string; event?: { name?: string } }> = [];
    let resolveReady: (() => void) | undefined;
    const ready = new Promise<void>((resolve) => {
      resolveReady = resolve;
    });
    const off = sdk.onEvent('', (envelope) => envelopes.push(envelope));
    const offReady = sdk.on({ types: ['event', 'subscribed'] }, (envelope) => {
      if (envelope.type === 'subscribed') resolveReady?.();
    });
    await ready;

    await sdk.fireEvent('wildcard.empty.selector', { payload: { ok: true } });

    const envelope = await waitFor(() =>
      envelopes.find((item) => item.event?.name === 'wildcard.empty.selector')
    );
    expect(envelope.type).toBe('event');
    offReady();
    off();
  });

  /*
  Scenario: Delivering a dynamic WS reply example
  Given a consumer connected to a receive channel and a conditioned reply example
  When the consumer sends a matching frame
  Then the consumer receives the reply body
  */
  it('should deliver a dynamic WS reply example', async () => {
    await withAsyncConsumer(server.baseUrl, CHANNEL, async (consumer) => {
      const id = await sdk
        .asyncChannel(CHANNEL)
        .onReply()
        .withConditions({ '{$message.payload.kind}': 'ping' })
        .respondWithOnce({ body: { kind: 'pong' } });
      expectNonEmptyString(id);

      consumer.send({ kind: 'ping' });

      const message = await consumer.waitForMessage(
        (m) => (m as { kind?: string }).kind === 'pong'
      );
      expect(message).toEqual({ kind: 'pong' });
      await sdk.deleteExample(id);
    });
  });

  /*
  Scenario: Delivering an unconditional dynamic reply example
  Given a consumer and an unconditional reply example registered after the static spec
  When the consumer sends any frame
  Then the dynamic reply takes precedence and is delivered
  */
  it('should deliver an unconditional dynamic reply example', async () => {
    await withAsyncConsumer(server.baseUrl, CHANNEL, async (consumer) => {
      const id = await sdk
        .asyncChannel(CHANNEL)
        .onReply()
        .respondWith({ body: { kind: 'fallback' } });
      expectNonEmptyString(id);

      consumer.send({ kind: 'anything' });

      const message = await consumer.waitForMessage(
        (m) => (m as { kind?: string }).kind === 'fallback'
      );
      expect(message).toEqual({ kind: 'fallback' });
      await sdk.deleteExample(id);
    });
  });

  /*
  Scenario: Matching event context data and per-connection recipients
  Given two consumers and an event example with an event data and connection condition
  When an event fires naming only the first consumer's connection id
  Then only the first consumer receives the message
  */
  it('should match event data and target a connection', async () => {
    await withAsyncConsumer(server.baseUrl, CHANNEL, async (first) => {
      const firstId = await waitFor(async () => {
        const list = await sdk.getConsumerList(CHANNEL);
        return list.length === 1 ? list[0]?.connectionId : undefined;
      });
      expectNonEmptyString(firstId);

      const second = await connectAsyncConsumer(server.baseUrl, CHANNEL);
      try {
        await waitFor(async () => {
          const list = await sdk.getConsumerList(CHANNEL);
          return list.length === 2 ? true : undefined;
        });

        const id = await sdk
          .asyncChannel(CHANNEL)
          .onEvent(SDKEvent.ANY)
          .withConditions({
            '{$event.name}': 'targeted',
            '{$event.parity}': { type: 'string' },
            '{$connection.id}': '{$event.connectionId}',
          })
          .pushOnce({ kind: 'targeted' });
        expectNonEmptyString(id);

        await sdk.fireEvent('targeted', {
          payload: { connectionId: firstId, parity: 'odd' },
        });

        const received = await first.waitForMessage(
          (m) => (m as { kind?: string }).kind === 'targeted'
        );
        expect(received).toEqual({ kind: 'targeted' });
        await expectNoViolation(
          () => second.messages().length > 0,
          'Non-targeted consumer received a message',
          250
        );
        expect(second.messages()).toEqual([]);

        await sdk.deleteExample(id);
      } finally {
        await second.close();
      }
    });
  });

  /*
  Scenario: Streaming live v0.1.3 push envelopes with a filter object
  Given the management stream subscribed with a filter object for push envelopes
  When an event-driven example emits a message
  Then a push envelope with seq and the payload is received after subscribed
  */
  it('should stream live push envelopes with filter object', async () => {
    const id = await sdk.asyncChannel(CHANNEL).onEvent('stream.live').push({ kind: 'streamed' });
    expectNonEmptyString(id);

    const pushes: Array<{
      type: string;
      seq?: number;
      push?: { channel?: string; payload?: unknown };
    }> = [];
    let resolveReady: (() => void) | undefined;
    const ready = new Promise<void>((resolve) => {
      resolveReady = resolve;
    });

    const offStream = sdk.on({ types: ['push', 'subscribed'] }, (envelope) => {
      if (envelope.type === 'subscribed') {
        resolveReady?.();
      } else if (envelope.type === 'push') {
        pushes.push(envelope);
      }
    });

    await ready;

    await sdk.fireEvent('stream.live', { payload: {} });

    const pushed = await waitFor(() => pushes[0]);
    expect(pushed.push?.channel).toBe(CHANNEL);
    expect(pushed.push?.payload).toEqual({ kind: 'streamed' });
    expect(typeof pushed.seq).toBe('number');

    await sdk.deleteExample(id);
    offStream();
  });

  /*
  Scenario: Filtering event envelopes by event name and type
  Given a stream subscribed to matching event-name globs and the event type
  When a non-matching event and then a matching event fire
  Then only the matching event envelope is delivered
  */
  it('should deliver only matching event names', async () => {
    const envelopes: Array<{ type: string; event?: { name?: string } }> = [];
    let resolveReady: (() => void) | undefined;
    const ready = new Promise<void>((resolve) => {
      resolveReady = resolve;
    });
    const off = sdk.on(
      { types: ['event', 'subscribed'], events: ['filter.match.*'] },
      (envelope) => {
        if (envelope.type === 'subscribed') {
          resolveReady?.();
        } else if (envelope.type === 'event') {
          envelopes.push(envelope);
        }
      }
    );
    await ready;

    await sdk.fireEvent('filter.other', { payload: { kind: 'ignored' } });
    await sdk.fireEvent('filter.match.one', { payload: { kind: 'matched' } });

    const envelope = await waitFor(() =>
      envelopes.find((item) => item.event?.name === 'filter.match.one')
    );
    expect(envelope.type).toBe('event');
    expect(envelopes.map((item) => item.event?.name)).toEqual(['filter.match.one']);
    off();
  });

  /*
  Scenario: Filtering push envelopes by channel
  Given a stream subscribed to one channel's push envelopes
  When non-matching and matching event examples emit push envelopes
  Then only the matching channel push envelope is delivered
  */
  it('should deliver only matching channel push envelopes', async () => {
    const pushes: Array<{ channel?: string; payload?: unknown }> = [];
    let resolveReady: (() => void) | undefined;
    const ready = new Promise<void>((resolve) => {
      resolveReady = resolve;
    });
    const off = sdk.on({ types: ['push', 'subscribed'], channels: [CHANNEL] }, (envelope) => {
      if (envelope.type === 'subscribed') {
        resolveReady?.();
      } else if (envelope.type === 'push') {
        pushes.push(envelope.push);
      }
    });
    await ready;

    const otherId = await sdk
      .asyncChannel(OTHER_CHANNEL)
      .onEvent('filter.channel.other')
      .push({ kind: 'ignored' });
    const matchedId = await sdk
      .asyncChannel(CHANNEL)
      .onEvent('filter.channel.matched')
      .push({ kind: 'matched' });
    expectNonEmptyString(otherId);
    expectNonEmptyString(matchedId);

    await sdk.fireEvent('filter.channel.other', { payload: {} });
    await sdk.fireEvent('filter.channel.matched', { payload: {} });

    const push = await waitFor(() =>
      pushes.find((item) => (item.payload as { kind?: string } | undefined)?.kind === 'matched')
    );
    expect(push.channel).toBe(CHANNEL);
    expect(pushes.map((item) => (item.payload as { kind?: string }).kind)).toEqual(['matched']);
    await sdk.deleteExample(otherId);
    await sdk.deleteExample(matchedId);
    off();
  });

  /*
  Scenario: Delivering a dynamic reply to an AsyncAPI HTTP target
  Given the server's HTTP-bound async channel
  When the SDK registers a reply with protocol http and the channel receives a matching request
  Then the dynamic status, header, and templated body are returned
  */
  it('should deliver a dynamic reply to an async HTTP target', async () => {
    const id = await sdk
      .asyncChannel(ASYNC_TEST_CHANNELS.HTTP_GREETING, 'http')
      .onReply()
      .withConditions({ '{$request.query.name}': 'ada' })
      .respondWith({
        code: 201,
        headers: { 'x-reply-kind': 'dynamic' },
        body: { greeting: '{$request.query.name}' },
      });
    expectNonEmptyString(id);

    const response = await fetch(`${server.baseUrl}${ASYNC_TEST_CHANNELS.HTTP_GREETING}?name=ada`);
    expect(response.status).toBe(201);
    expect(response.headers.get('x-reply-kind')).toBe('dynamic');
    expect(await response.json()).toEqual({ greeting: 'ada' });
    await sdk.deleteExample(id);
  });
});

describe('Async SignalR target integration', () => {
  let server: Awaited<ReturnType<typeof startOASMockServer>>;
  let sdk: MockSDK;

  beforeAll(async () => {
    server = await startOASMockServer({
      apiSpec: TEST_CONSTANTS.SIGNALR_API_SPEC_PATH,
      prefix: TEST_PREFIXES.ASYNC,
    });
    sdk = new MockSDK(server.baseUrl);
  }, DEFAULT_TIMEOUTS.SERVER_START);

  afterAll(async () => {
    sdk?.close();
    if (server) {
      await server.stop();
    }
  }, DEFAULT_TIMEOUTS.SERVER_STOP);

  /*
  Scenario: Listing and pushing to a SignalR consumer target
  Given a connected SignalR stream consumer on a prefixed hub channel
  When the SDK binds the channel with protocol signalr and pushes a message
  Then the consumer is listed with its hub path and receives static and pushed items
  */
  it('should list and push to a SignalR target', async () => {
    const consumer = await connectSignalRConsumer(
      server.baseUrl,
      SIGNALR_TEST.HUB_PATH,
      SIGNALR_TEST.STREAM_TARGET
    );
    try {
      expect(
        await consumer.waitForItem((item) => (item as { kind?: string }).kind === 'initial')
      ).toEqual({ kind: 'initial' });

      const channel = sdk.asyncChannel(SIGNALR_TEST.CHANNEL, 'signalr');
      const target = await waitForSingleConsumer(() => channel.getConsumerList());
      expect(target).toMatchObject({
        connectionId: consumer.connectionId,
        channel: SIGNALR_TEST.CHANNEL,
        protocol: 'signalr',
        path: SIGNALR_TEST.HUB_PATH,
      });

      await channel.push({ kind: 'signalr-push' });
      expect(
        await consumer.waitForItem((item) => (item as { kind?: string }).kind === 'signalr-push')
      ).toEqual({ kind: 'signalr-push' });
    } finally {
      await consumer.close();
    }

    await waitFor(async () => {
      const remaining = await sdk.getConsumerList(SIGNALR_TEST.CHANNEL);
      return remaining.length === 0 ? true : undefined;
    });
  });
});
