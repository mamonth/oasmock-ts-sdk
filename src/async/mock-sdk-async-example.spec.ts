/*
Scenario: Building async examples with event/interval triggers
Given a MockSDK stub and a channel
When event/interval builders are chained with conditions, delay, and options
Then addAsyncExample is called with mapped async params
*/

import { beforeEach, describe, expect, it } from 'vitest';
import { OASMockValidationError } from '../errors';
import type { AsyncTrigger, IAsyncExampleRegistrar } from '../index';
import { MockSDK } from '../mock-sdk';
import { captureError, captureRejection } from '../test-support/errors';
import {
  type IAsyncEventExample,
  type IAsyncExample,
  type IAsyncExampleRequest,
  SDKEvent,
  type TAsyncConditions,
  type TAsyncProtocol,
} from '../types';
import { MockSDKAsyncEventExample, MockSDKAsyncExample } from './mock-sdk-async-example';

const CHANNEL = '/schema/user/updates';
const BASE_URL = 'http://localhost:19191';

const registeredParams: IAsyncExampleRequest[] = [];
const stubSdk: IAsyncExampleRegistrar = {
  addAsyncExample: async (params) => {
    registeredParams.push(params);
    return 'example-1';
  },
};

function firstAsyncExampleRequest(): IAsyncExampleRequest {
  const params = registeredParams[0];
  if (!params) {
    throw new Error('Expected addAsyncExample to be called');
  }
  return params;
}

beforeEach(() => {
  registeredParams.length = 0;
});

function eventExample(
  name: string | undefined,
  channel = CHANNEL,
  protocol: TAsyncProtocol = 'ws'
): MockSDKAsyncEventExample {
  const trigger: AsyncTrigger = { kind: 'event', name };
  return new MockSDKAsyncEventExample(stubSdk, channel, protocol, trigger);
}

function intervalExample(interval = 1000): MockSDKAsyncExample {
  const trigger: AsyncTrigger = { kind: 'interval', interval };
  return new MockSDKAsyncExample(stubSdk, CHANNEL, 'ws', trigger);
}

function pushWithOptions(
  example: IAsyncExample,
  payload: unknown,
  options: unknown
): Promise<string> {
  // @ts-expect-error intentionally malformed runtime push options
  return example.push(payload, options);
}

function pushOnceWithOptions(
  example: IAsyncEventExample,
  payload: unknown,
  options: unknown
): Promise<string> {
  // @ts-expect-error intentionally malformed runtime push options
  return example.pushOnce(payload, options);
}

function constructExample(
  sdk: unknown,
  channel: unknown,
  protocol: unknown,
  trigger: unknown
): MockSDKAsyncExample {
  // @ts-expect-error intentionally invalid runtime constructor inputs
  return new MockSDKAsyncExample(sdk, channel, protocol, trigger);
}

function constructEventExample(
  sdk: unknown,
  channel: unknown,
  protocol: unknown,
  trigger: unknown
): MockSDKAsyncEventExample {
  // @ts-expect-error intentionally invalid runtime constructor inputs
  return new MockSDKAsyncEventExample(sdk, channel, protocol, trigger);
}

type TFetchCall = Parameters<typeof fetch>;

interface IFetchRecorder {
  calls: TFetchCall[];
  fetch: typeof fetch;
}

function createFetchRecorder(): IFetchRecorder {
  const calls: TFetchCall[] = [];
  const fetchStub: typeof fetch = async (...args) => {
    calls.push(args);
    throw new Error('Unexpected HTTP request');
  };
  return { calls, fetch: fetchStub };
}

function createRealSdk(): { sdk: MockSDK; fetchCalls: TFetchCall[] } {
  const { calls: fetchCalls, fetch: fetchStub } = createFetchRecorder();
  const sdk = new MockSDK(BASE_URL, { fetch: fetchStub, trackExamples: false });
  return { sdk, fetchCalls };
}

function realEventExample(): {
  example: IAsyncEventExample;
  fetchCalls: TFetchCall[];
} {
  const { sdk, fetchCalls } = createRealSdk();
  const example = sdk.asyncChannel(CHANNEL).onEvent('user.created');
  return { example, fetchCalls };
}

describe('MockSDKAsyncEventExample', () => {
  /*
  Scenario: Registering an event-driven example
  Given an event example with a named event
  When push is called
  Then addAsyncExample is called with the identity condition
  */
  it('should pin the event identity condition', async () => {
    const example = eventExample('user.created');

    const id = await example.push({ kind: 'greeting' });

    expect(id).toBe('example-1');
    expect(registeredParams).toEqual([
      {
        channel: CHANNEL,
        protocol: 'ws',
        kind: 'event',
        conditions: { '{$event.name}': 'user.created' },
        interval: undefined,
        delay: undefined,
        once: undefined,
        ttl: undefined,
        validate: undefined,
        payload: { kind: 'greeting' },
      },
    ]);
  });

  /*
  Scenario: Merging user conditions with the identity
  Given an event example and extra connection conditions
  When withConditions and push are called
  Then the identity and extra conditions are both present
  */
  it('should merge user conditions with identity', async () => {
    const example = eventExample('user.created').withConditions({
      '{$connection.id}': 'conn-1',
    });

    await example.push({});

    const params = firstAsyncExampleRequest();
    expect(params.conditions).toEqual({
      '{$event.name}': 'user.created',
      '{$connection.id}': 'conn-1',
    });
  });

  /*
  Scenario: Registering a one-shot event example
  Given an event example
  When pushOnce is called
  Then once is true and the raw ttl is forwarded
  */
  it('should register a one-shot example via pushOnce', async () => {
    const example = eventExample('user.created');

    await example.pushOnce({ hello: true }, { ttl: '10s' });

    const params = firstAsyncExampleRequest();
    expect(params.once).toBe(true);
    expect(params.ttl).toBe('10s');
  });

  /*
  Scenario: Forwarding raw delay for shared normalization
  Given an event example
  When withDelay and push are called
  Then the raw delay is forwarded to addAsyncExample for normalization
  */
  it('should forward raw delay to addAsyncExample', async () => {
    const example = eventExample('user.created').withDelay('1s');

    await example.push({});

    expect(firstAsyncExampleRequest().delay).toBe('1s');
  });

  /*
  Scenario: Forwarding raw ttl durations
  Given an event example
  When push is called with a ttl string
  Then the raw ttl and options are forwarded for shared normalization
  */
  it('should forward raw ttl durations', async () => {
    const example = eventExample('user.created');

    await example.push({}, { ttl: '10s', validate: false });

    const params = firstAsyncExampleRequest();
    expect(params.ttl).toBe('10s');
    expect(params.validate).toBe(false);
  });

  /*
  Scenario: Rejecting wildcard event identity without event conditions
  Given an event example with SDKEvent.ANY and no conditions
  When push is called
  Then throws requiring an event-context condition
  */
  it('should throw for SDKEvent.ANY without event conditions', async () => {
    const example = eventExample(SDKEvent.ANY);

    const error = await captureRejection<Error>(() => example.push({}));
    expect(error).toBeInstanceOf(OASMockValidationError);
    expect(error.message).toContain('Event examples require an event-context condition');
    expect(registeredParams).toEqual([]);
  });

  /*
  Scenario: Rejecting wildcard event examples with only non-event conditions
  Given an event example with SDKEvent.ANY and conditions lacking event context
  When push is called
  Then throws requiring an event-context condition before registering
  */
  it.each<[string, TAsyncConditions]>([
    ['message-only', { '{$message.payload.kind}': 'ping' }],
    ['request-only', { '{$request.body.id}': '1' }],
    ['channel-only', { '{$channel.name}': 'updates' }],
    ['connection-only', { '{$connection.id}': 'conn-1' }],
    ['literal-only', { static: 'value' }],
  ])('should reject wildcard event examples with %s conditions', async (_name, conditions) => {
    const example = eventExample(SDKEvent.ANY).withConditions(conditions);

    const error = await captureRejection<Error>(() => example.push({}));
    expect(error).toBeInstanceOf(OASMockValidationError);
    expect(error.message).toContain('Event examples require an event-context condition');
    expect(registeredParams).toEqual([]);
  });

  /*
  Scenario: Supporting wildcard event identities with explicit event conditions
  Given an event example with SDKEvent.ANY and an event context condition
  When push is called
  Then registers without adding an event.name pin
  */
  it.each<[string, TAsyncConditions]>([
    ['event name', { '{$event.name}': 'user.created' }],
    ['arbitrary event field', { '{$event.parity}': 'odd' }],
  ])('should allow SDKEvent.ANY with %s condition', async (_name, conditions) => {
    const example = eventExample(SDKEvent.ANY).withConditions(conditions);

    const id = await example.push({ ok: true });

    expect(id).toBe('example-1');
    expect(firstAsyncExampleRequest().conditions).toEqual(conditions);
  });

  /*
  Scenario: Supporting wildcard event identity with event conditions
  Given an event example with SDKEvent.ANY and an event data condition
  When push is called
  Then registers without an event.name pin
  */
  it('should allow SDKEvent.ANY with event context conditions', async () => {
    const example = eventExample(SDKEvent.ANY).withConditions({
      '{$event.data}': { type: 'object' },
      '{$connection.id}': 'conn-1',
    });

    const id = await example.push({ ok: true });

    expect(id).toBe('example-1');
    expect(registeredParams).toEqual([
      expect.objectContaining({
        conditions: {
          '{$event.data}': { type: 'object' },
          '{$connection.id}': 'conn-1',
        },
      }),
    ]);
  });

  /*
  Scenario: Building built-in trigger identity
  Given an event example for the connect trigger
  When push is called
  Then the identity pin is the built-in name
  */
  it('should support built-in triggers', async () => {
    const example = eventExample(SDKEvent.RECEIVE);

    await example.push({});

    expect(firstAsyncExampleRequest().conditions).toEqual({
      '{$event.name}': 'receive',
    });
  });
});

describe('MockSDKAsyncExample (interval)', () => {
  /*
  Scenario: Registering an interval example
  Given an interval example
  When push is called
  Then addAsyncExample is called with the interval and raw ttl
  */
  it('should register a periodic example', async () => {
    const example = intervalExample(1000);

    const id = await example.push({ ping: 'pong' }, { ttl: '10s', validate: false });

    expect(id).toBe('example-1');
    const params = firstAsyncExampleRequest();
    expect(params.interval).toBe(1000);
    expect(params.ttl).toBe('10s');
    expect(params.validate).toBe(false);
    expect(params.conditions).toBeUndefined();
  });

  /*
  Scenario: Rejecting conditions on interval examples
  Given an interval example
  When withConditions is called
  Then throws because interval is single-trigger
  */
  it('should reject conditions on interval examples', () => {
    const example = intervalExample(1000);

    const error = captureError<Error>(() => example.withConditions({ '{$event.name}': 'x' }));
    expect(error).toBeInstanceOf(OASMockValidationError);
    expect(error.message).toContain(
      'Interval examples are single-trigger and cannot have conditions'
    );
  });
});

describe('MockSDKAsyncExample validation and push options', () => {
  /*
  Scenario: Rejecting malformed async push options
  Given null, array, or string options to push or pushOnce
  When the builder method is called
  Then it rejects with OASMockValidationError before calling addAsyncExample
  */
  it.each<[string, unknown]>([
    ['null', null],
    ['array', []],
    ['string', 'options'],
    ['number', 1],
  ])('push should reject %s options', async (_name, options) => {
    const error = await captureRejection<Error>(() =>
      pushWithOptions(eventExample('user.created'), {}, options)
    );

    expect(error).toBeInstanceOf(OASMockValidationError);
    expect(registeredParams).toEqual([]);
  });

  /*
  Scenario: Rejecting malformed async pushOnce options
  Given null, array, or string options to pushOnce
  When pushOnce is called
  Then it rejects with OASMockValidationError before calling addAsyncExample
  */
  it.each<[string, unknown]>([
    ['null', null],
    ['array', []],
    ['string', 'options'],
  ])('pushOnce should reject %s options', async (_name, options) => {
    const error = await captureRejection<Error>(() =>
      pushOnceWithOptions(eventExample('user.created'), {}, options)
    );

    expect(error).toBeInstanceOf(OASMockValidationError);
    expect(registeredParams).toEqual([]);
  });

  /*
  Scenario: Rejecting malformed async pushOnce once flags
  Given non-boolean once values on pushOnce
  When pushOnce is called
  Then it rejects with OASMockValidationError before calling addAsyncExample
  */
  it.each<[string, unknown]>([
    ['string once', 'yes'],
    ['number once', 1],
    ['null once', null],
  ])('pushOnce should reject %s', async (_name, value) => {
    const error = await captureRejection<Error>(() =>
      pushOnceWithOptions(eventExample('user.created'), {}, { once: value })
    );

    expect(error).toBeInstanceOf(OASMockValidationError);
    expect(registeredParams).toEqual([]);
  });

  /*
  Scenario: Rejecting malformed async conditions on builders
  Given null, array, or string conditions
  When withConditions is called
  Then it throws OASMockValidationError instead of silently ignoring the input
  */
  it.each<[string, unknown]>([
    ['null', null],
    ['array', []],
    ['string', 'conditions'],
  ])('withConditions should reject %s', (_name, conditions) => {
    const error = captureError<Error>(() => {
      // @ts-expect-error intentionally malformed runtime conditions
      return eventExample('user.created').withConditions(conditions);
    });

    expect(error).toBeInstanceOf(OASMockValidationError);
    expect(error.message).toContain('Async conditions must be a non-null object');
  });

  /*
  Scenario: Forwarding response options through event push
  Given an event builder and push options with code and headers
  When push is called
  Then addAsyncExample receives those response options alongside existing options
  */
  it('should forward code and headers through push options', async () => {
    const example = eventExample('user.created');

    await example.push(
      { ok: true },
      {
        code: 201,
        headers: { 'x-reply': ['a', 'b'] },
        ttl: '10s',
        validate: false,
      }
    );

    expect(firstAsyncExampleRequest()).toMatchObject({
      code: 201,
      headers: { 'x-reply': ['a', 'b'] },
      ttl: '10s',
      validate: false,
      payload: { ok: true },
    });
  });

  /*
  Scenario: Rejecting runtime drop on emission push or pushOnce
  Given event or interval examples
  When push or pushOnce is called with a runtime drop option
  Then it rejects with OASMockValidationError before calling addAsyncExample
  */
  it.each<[string, () => Promise<string>]>([
    [
      'event push',
      () => pushWithOptions(eventExample('user.created'), { ok: true }, { drop: 'reset' }),
    ],
    [
      'event pushOnce',
      () => pushOnceWithOptions(eventExample('user.created'), { ok: true }, { drop: 'reset' }),
    ],
    [
      'interval push',
      () => pushWithOptions(intervalExample(1000), { ok: true }, { drop: 'reset' }),
    ],
  ])('should reject drop on %s', async (_name, call) => {
    const error = await captureRejection<Error>(() => call());

    expect(error).toBeInstanceOf(OASMockValidationError);
    expect(error.message).toContain('drop is valid only for reply/response examples');
    expect(registeredParams).toEqual([]);
  });

  /*
  Scenario: Forwarding response options through pushOnce
  Given an event builder and pushOnce options with code and headers
  When pushOnce is called
  Then addAsyncExample receives once true and the forwarded response options
  */
  it('should forward response options through pushOnce', async () => {
    const example = eventExample('user.created');

    await example.pushOnce({ ok: true }, { code: 202, headers: { 'x-reply': 'yes' } });

    expect(firstAsyncExampleRequest()).toMatchObject({
      once: true,
      code: 202,
      headers: { 'x-reply': 'yes' },
    });
  });
});

describe('MockSDKAsyncExample real-flow validation', () => {
  /*
  Scenario: Rejecting malformed push inputs through the real SDK flow
  Given an event builder with an invalid delay, ttl, once, or validate value
  When push is called on a real builder
  Then it rejects with OASMockValidationError before any HTTP request
  */
  it.each<[string, (example: IAsyncEventExample) => Promise<string>, RegExp]>([
    ['invalid delay', (example) => example.withDelay('soon').push({}), /Invalid duration: soon/],
    ['invalid ttl', (example) => example.push({}, { ttl: '500ms' }), /ttl must|Invalid duration/],
    [
      'string once',
      (example) => pushWithOptions(example, {}, { once: 'yes' }),
      /Async example once must be a boolean/,
    ],
    [
      'number once',
      (example) => pushWithOptions(example, {}, { once: 1 }),
      /Async example once must be a boolean/,
    ],
    [
      'null once',
      (example) => pushWithOptions(example, {}, { once: null }),
      /Async example once must be a boolean/,
    ],
    [
      'string validate',
      (example) => pushWithOptions(example, {}, { validate: 'no' }),
      /Async example validate must be a boolean/,
    ],
    [
      'number validate',
      (example) => pushWithOptions(example, {}, { validate: 0 }),
      /Async example validate must be a boolean/,
    ],
    [
      'null validate',
      (example) => pushWithOptions(example, {}, { validate: null }),
      /Async example validate must be a boolean/,
    ],
  ])('should reject %s before HTTP', async (_name, call, message) => {
    const { example, fetchCalls } = realEventExample();

    const error = await captureRejection<Error>(() => call(example));
    expect(error).toBeInstanceOf(OASMockValidationError);
    expect(error.message).toMatch(message);
    expect(fetchCalls).toEqual([]);
  });

  /*
  Scenario: Rejecting malformed pushOnce options through the real SDK flow
  Given an event builder with malformed once or validate pushOnce options
  When pushOnce is called on a real builder
  Then it rejects with OASMockValidationError before any HTTP request
  */
  it.each<[string, Record<string, unknown>, RegExp]>([
    ['string once', { once: 'yes' }, /Async push once must be a boolean/],
    ['number once', { once: 1 }, /Async push once must be a boolean/],
    ['null once', { once: null }, /Async push once must be a boolean/],
    ['string validate', { validate: 'no' }, /Async example validate must be a boolean/],
    ['number validate', { validate: 0 }, /Async example validate must be a boolean/],
    ['null validate', { validate: null }, /Async example validate must be a boolean/],
  ])('should reject malformed pushOnce %s before HTTP', async (_name, options, message) => {
    const { example, fetchCalls } = realEventExample();

    const error = await captureRejection<Error>(() => pushOnceWithOptions(example, {}, options));
    expect(error).toBeInstanceOf(OASMockValidationError);
    expect(error.message).toMatch(message);
    expect(fetchCalls).toEqual([]);
  });

  /*
  Scenario: Rejecting invalid event conditions through the real SDK flow
  Given an event builder with mixed reply-context conditions or a templated identity
  When push is called on a real builder
  Then it rejects with OASMockValidationError before any HTTP request
  */
  it.each<[string, (sdk: MockSDK) => IAsyncEventExample, RegExp]>([
    [
      'mixed reply-context conditions',
      (sdk) =>
        sdk.asyncChannel(CHANNEL).onEvent('user.created').withConditions({
          '{$message.payload.kind}': 'ping',
        }),
      /Event examples cannot mix reply contexts/,
    ],
    [
      'templated event identity',
      (sdk) => sdk.asyncChannel(CHANNEL).onEvent('order-{$state.tenant}'),
      /Event name must be a literal string/,
    ],
  ])('should reject event %s before HTTP', async (_name, buildExample, message) => {
    const { sdk, fetchCalls } = createRealSdk();
    const example = buildExample(sdk);

    const error = await captureRejection<Error>(() => example.push({}));
    expect(error).toBeInstanceOf(OASMockValidationError);
    expect(error.message).toMatch(message);
    expect(fetchCalls).toEqual([]);
  });
});

describe('MockSDKAsyncExample direct construction validation', () => {
  /*
  Scenario: Rejecting invalid SDK registrars at construction
  Given a registrar missing a callable addAsyncExample method
  When an async example builder is constructed directly
  Then it throws OASMockValidationError
  */
  it.each<[string, unknown]>([
    ['null registrar', null],
    ['empty registrar', {}],
    ['non-callable addAsyncExample', { addAsyncExample: 'no' }],
  ])('should reject %s', (_name, sdk) => {
    const error = captureError(() =>
      constructExample(sdk, CHANNEL, 'ws', { kind: 'interval', interval: 1000 })
    );

    expect(error).toBeInstanceOf(OASMockValidationError);
  });

  /*
  Scenario: Rejecting invalid channel and protocol at direct construction
  Given an empty/whitespace channel or an unsupported protocol
  When an async example builder is constructed directly
  Then it throws OASMockValidationError
  */
  it.each<[string, string, unknown]>([
    ['empty channel', '', 'ws'],
    ['whitespace channel', '   ', 'ws'],
    ['unsupported protocol', CHANNEL, 'ftp'],
  ])('should reject %s', (_name, channel, protocol) => {
    const intervalTrigger = { kind: 'interval', interval: 1000 };
    const eventTrigger = { kind: 'event', name: 'x' };

    expect(
      captureError(() => constructExample(stubSdk, channel, protocol, intervalTrigger))
    ).toBeInstanceOf(OASMockValidationError);
    expect(
      captureError(() => constructEventExample(stubSdk, channel, protocol, eventTrigger))
    ).toBeInstanceOf(OASMockValidationError);
  });

  /*
  Scenario: Rejecting malformed trigger shapes at direct construction
  Given a trigger that is not an object, has an unknown kind, or has an invalid payload
  When an async example builder is constructed directly
  Then it throws OASMockValidationError
  */
  it.each<[string, unknown]>([
    ['null trigger', null],
    ['array trigger', []],
    ['unknown trigger kind', { kind: 'cron' }],
    ['non-string event name', { kind: 'event', name: 1 }],
    ['empty event name', { kind: 'event', name: '' }],
    ['missing interval', { kind: 'interval' }],
    ['string interval', { kind: 'interval', interval: '1s' }],
    ['zero interval', { kind: 'interval', interval: 0 }],
    ['fractional interval', { kind: 'interval', interval: 1.5 }],
  ])('should reject %s', (_name, trigger) => {
    const error = captureError(() => constructExample(stubSdk, CHANNEL, 'ws', trigger));

    expect(error).toBeInstanceOf(OASMockValidationError);
  });

  /*
  Scenario: Rejecting an interval trigger for the event example class
  Given an interval trigger passed to MockSDKAsyncEventExample
  When the event example is constructed directly
  Then it throws OASMockValidationError
  */
  it('should reject an interval trigger on the event example class', () => {
    const trigger: AsyncTrigger = { kind: 'interval', interval: 1000 };

    const error = captureError(() => constructEventExample(stubSdk, CHANNEL, 'ws', trigger));

    expect(error).toBeInstanceOf(OASMockValidationError);
  });
});

describe('MockSDKAsyncExample kind and unknown push options', () => {
  /*
  Scenario: Rejecting unknown async push options before registration
  Given event or interval push/pushOnce calls with an unknown option key
  When the builder method is called
  Then it rejects with OASMockValidationError naming the key and allowed keys
  */
  it.each<[string, () => Promise<string>]>([
    [
      'event push',
      () => pushWithOptions(eventExample('user.created'), { ok: true }, { typo: true }),
    ],
    [
      'event pushOnce',
      () => pushOnceWithOptions(eventExample('user.created'), { ok: true }, { typo: true }),
    ],
    ['interval push', () => pushWithOptions(intervalExample(1000), { ok: true }, { typo: true })],
  ])('should reject unknown push options for %s', async (_name, call) => {
    const error = await captureRejection<Error>(() => call());

    expect(error).toBeInstanceOf(OASMockValidationError);
    expect(error.message).toMatch(/Unknown async push option key: "typo"\. Allowed keys: .*drop/);
    expect(registeredParams).toEqual([]);
  });

  /*
  Scenario: Rejecting unknown push options with undefined values
  Given an async push option object with an unknown key mapped to undefined
  When push is called
  Then it rejects with OASMockValidationError before addAsyncExample
  */
  it('should reject unknown push options with undefined values', async () => {
    const error = await captureRejection<Error>(() =>
      pushWithOptions(eventExample('user.created'), {}, { typo: undefined })
    );

    expect(error).toBeInstanceOf(OASMockValidationError);
    expect(registeredParams).toEqual([]);
  });

  /*
  Scenario: Passing explicit trigger kinds to addAsyncExample
  Given interval and event builders
  When push is called
  Then addAsyncExample receives the explicit client-side kind discriminator
  */
  it.each<[string, () => MockSDKAsyncExample, 'event' | 'interval']>([
    ['event builder', () => eventExample('user.created'), 'event'],
    ['interval builder', () => intervalExample(1000), 'interval'],
  ])('should pass explicit %s kind', async (_name, makeExample, kind) => {
    await makeExample().push({ ok: true });

    expect(firstAsyncExampleRequest().kind).toBe(kind);
  });
});
