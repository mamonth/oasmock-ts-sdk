/*
Scenario: Building async examples with event/interval triggers
Given a MockSDK stub and a channel
When event/interval builders are chained with conditions, delay, and options
Then addAsyncExample is called with mapped async params
*/

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OASMockValidationError } from '../errors';
import type { IAsyncExampleRegistrar } from '../internal/ports';
import { MockSDK } from '../mock-sdk';
import { type IAsyncExampleRequest, SDKEvent, type TAsyncConditions } from '../types';
import { MockSDKAsyncEventExample, MockSDKAsyncExample } from './mock-sdk-async-example';

const mockAddAsyncExample = vi.fn<IAsyncExampleRegistrar['addAsyncExample']>();
const mockSdk: IAsyncExampleRegistrar = { addAsyncExample: mockAddAsyncExample };

function firstAsyncExampleRequest(): IAsyncExampleRequest {
  const call = mockAddAsyncExample.mock.calls[0];
  if (!call) {
    throw new Error('Expected addAsyncExample to be called');
  }
  return call[0];
}

beforeEach(() => {
  mockAddAsyncExample.mockClear();
});

function eventExample(
  name: string | undefined,
  channel = '/schema/user/updates',
  protocol = 'ws' as const
): MockSDKAsyncEventExample {
  return new MockSDKAsyncEventExample(mockSdk, channel, protocol, { kind: 'event', name });
}

function intervalExample(interval = 1000): MockSDKAsyncExample {
  return new MockSDKAsyncExample(mockSdk, '/schema/user/updates', 'ws', {
    kind: 'interval',
    interval,
  });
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
    mockAddAsyncExample.mockResolvedValue('example-1');

    const id = await example.push({ kind: 'greeting' });

    expect(id).toBe('example-1');
    expect(mockAddAsyncExample).toHaveBeenCalledWith({
      channel: '/schema/user/updates',
      protocol: 'ws',
      kind: 'event',
      conditions: { '{$event.name}': 'user.created' },
      interval: undefined,
      delay: undefined,
      once: undefined,
      ttl: undefined,
      validate: undefined,
      payload: { kind: 'greeting' },
    });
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
    mockAddAsyncExample.mockResolvedValue('example-1');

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
    mockAddAsyncExample.mockResolvedValue('example-1');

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
    mockAddAsyncExample.mockResolvedValue('example-1');

    await example.push({});

    expect(firstAsyncExampleRequest().delay).toBe('1s');
  });

  /*
  Scenario: Deferring invalid delay validation to addAsyncExample
  Given an event example configured with an invalid delay duration
  When withDelay is called and then push is attempted
  Then withDelay does not throw and the raw delay is forwarded for shared validation
  */
  it('should defer invalid delay validation to addAsyncExample', async () => {
    const example = eventExample('user.created');
    expect(() => example.withDelay('soon')).not.toThrow();
    mockAddAsyncExample.mockResolvedValue('example-1');

    await example.push({});

    expect(firstAsyncExampleRequest().delay).toBe('soon');
  });

  /*
  Scenario: Forwarding raw ttl durations
  Given an event example
  When push is called with a ttl string
  Then the raw ttl and options are forwarded for shared normalization
  */
  it('should forward raw ttl durations', async () => {
    const example = eventExample('user.created');
    mockAddAsyncExample.mockResolvedValue('example-1');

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

    await expect(example.push({})).rejects.toThrow(
      'Event examples require an event-context condition'
    );
    expect(mockAddAsyncExample).not.toHaveBeenCalled();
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

    await expect(example.push({})).rejects.toThrow(
      'Event examples require an event-context condition'
    );
    expect(mockAddAsyncExample).not.toHaveBeenCalled();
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
    mockAddAsyncExample.mockResolvedValue('example-1');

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
    mockAddAsyncExample.mockResolvedValue('example-1');

    const id = await example.push({ ok: true });

    expect(id).toBe('example-1');
    expect(mockAddAsyncExample).toHaveBeenCalledWith(
      expect.objectContaining({
        conditions: {
          '{$event.data}': { type: 'object' },
          '{$connection.id}': 'conn-1',
        },
      })
    );
  });

  /*
  Scenario: Forwarding reply-context conditions for shared validation
  Given a concrete event example with a reply-context condition
  When push is called
  Then the raw conditions are passed to addAsyncExample
  */
  it('should forward reply-context conditions to addAsyncExample', async () => {
    const example = eventExample('user.created').withConditions({
      '{$message.payload.kind}': 'ping',
    });
    mockAddAsyncExample.mockResolvedValue('example-1');

    await example.push({});

    expect(firstAsyncExampleRequest().conditions).toEqual({
      '{$event.name}': 'user.created',
      '{$message.payload.kind}': 'ping',
    });
  });

  /*
  Scenario: Forwarding templated event identity values
  Given an event example whose identity value contains a template
  When push is called
  Then the raw identity condition is passed to addAsyncExample
  */
  it('should forward templated event identity values to addAsyncExample', async () => {
    const example = eventExample('order-{$state.tenant}');
    mockAddAsyncExample.mockResolvedValue('example-1');

    await example.push({});

    expect(firstAsyncExampleRequest().conditions).toEqual({
      '{$event.name}': 'order-{$state.tenant}',
    });
  });

  /*
  Scenario: Building built-in trigger identity
  Given an event example for the connect trigger
  When push is called
  Then the identity pin is the built-in name
  */
  it('should support built-in triggers', async () => {
    const example = eventExample(SDKEvent.RECEIVE);
    mockAddAsyncExample.mockResolvedValue('example-1');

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
    mockAddAsyncExample.mockResolvedValue('example-2');

    const id = await example.push({ ping: 'pong' }, { ttl: '10s', validate: false });

    expect(id).toBe('example-2');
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
    expect(() => example.withConditions({ '{$event.name}': 'x' })).toThrow(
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
    const example = eventExample('user.created');

    await expect(
      example.push({}, options as Parameters<typeof example.push>[1])
    ).rejects.toBeInstanceOf(OASMockValidationError);
    expect(mockAddAsyncExample).not.toHaveBeenCalled();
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
    const example = eventExample('user.created');

    await expect(
      example.pushOnce({}, options as Parameters<typeof example.pushOnce>[1])
    ).rejects.toMatchObject({ name: 'OASMockValidationError' });
    expect(mockAddAsyncExample).not.toHaveBeenCalled();
  });

  /*
  Scenario: Forwarding raw async push once and validate flags
  Given non-boolean once or validate values on push
  When push is called
  Then the raw values are forwarded to addAsyncExample for shared validation
  */
  it.each<[string, 'once' | 'validate', unknown]>([
    ['string once', 'once', 'yes'],
    ['number once', 'once', 1],
    ['null once', 'once', null],
    ['string validate', 'validate', 'no'],
    ['number validate', 'validate', 0],
    ['null validate', 'validate', null],
  ])('push should forward raw %s to addAsyncExample', async (_name, field, value) => {
    const example = eventExample('user.created');
    mockAddAsyncExample.mockResolvedValue('example-1');

    await example.push({}, { [field]: value } as unknown as Parameters<typeof example.push>[1]);

    expect(firstAsyncExampleRequest()[field]).toBe(value);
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
    const example = eventExample('user.created');

    await expect(
      example.pushOnce({}, { once: value } as unknown as Parameters<typeof example.pushOnce>[1])
    ).rejects.toBeInstanceOf(OASMockValidationError);
    expect(mockAddAsyncExample).not.toHaveBeenCalled();
  });

  /*
  Scenario: Forwarding malformed validate flags from pushOnce for shared validation
  Given non-boolean validate values on pushOnce
  When pushOnce is called
  Then the raw validate value is forwarded to addAsyncExample
  */
  it.each<[string, unknown]>([
    ['string validate', 'no'],
    ['number validate', 0],
    ['null validate', null],
  ])('pushOnce should forward raw %s to addAsyncExample', async (_name, value) => {
    const example = eventExample('user.created');
    mockAddAsyncExample.mockResolvedValue('example-1');

    await example.pushOnce({}, { validate: value } as unknown as Parameters<
      typeof example.pushOnce
    >[1]);

    expect(firstAsyncExampleRequest().validate).toBe(value);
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
    const example = eventExample('user.created');

    expect(() => example.withConditions(conditions as never)).toThrow(
      'Async conditions must be a non-null object'
    );
  });

  /*
  Scenario: Forwarding response options through event push
  Given an event builder and push options with code and headers
  When push is called
  Then addAsyncExample receives those response options alongside existing options
  */
  it('should forward code and headers through push options', async () => {
    const example = eventExample('user.created');
    mockAddAsyncExample.mockResolvedValue('example-1');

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
  it.each<[string, () => MockSDKAsyncEventExample | MockSDKAsyncExample, 'push' | 'pushOnce']>([
    ['event push', () => eventExample('user.created'), 'push'],
    ['event pushOnce', () => eventExample('user.created'), 'pushOnce'],
    ['interval push', () => intervalExample(1000), 'push'],
  ])('should reject drop on %s', async (_name, makeExample, method) => {
    const example = makeExample();
    const options = { drop: 'reset' } as unknown as Parameters<typeof example.push>[1];
    const result =
      method === 'push'
        ? example.push({ ok: true }, options)
        : (example as MockSDKAsyncEventExample).pushOnce({ ok: true }, options);

    await expect(result).rejects.toBeInstanceOf(OASMockValidationError);
    await expect(result).rejects.toThrow('drop is valid only for reply/response examples');
    expect(mockAddAsyncExample).not.toHaveBeenCalled();
  });

  /*
  Scenario: Forwarding response options through pushOnce
  Given an event builder and pushOnce options with code and headers
  When pushOnce is called
  Then addAsyncExample receives once true and the forwarded response options
  */
  it('should forward response options through pushOnce', async () => {
    const example = eventExample('user.created');
    mockAddAsyncExample.mockResolvedValue('example-1');

    await example.pushOnce({ ok: true }, { code: 202, headers: { 'x-reply': 'yes' } });

    expect(firstAsyncExampleRequest()).toMatchObject({
      once: true,
      code: 202,
      headers: { 'x-reply': 'yes' },
    });
  });
});

describe('MockSDKAsyncExample real-flow validation', () => {
  function realEventExample(): {
    example: MockSDKAsyncEventExample;
    fetchMock: ReturnType<typeof vi.fn>;
  } {
    const fetchMock = vi.fn();
    const sdk = new MockSDK('http://localhost:19191', {
      fetch: fetchMock as unknown as typeof fetch,
      trackExamples: false,
    });
    return {
      example: new MockSDKAsyncEventExample(sdk, '/schema/user/updates', 'ws', {
        kind: 'event',
        name: 'user.created',
      }),
      fetchMock,
    };
  }

  /*
  Scenario: Rejecting malformed push inputs through the real SDK flow
  Given an event builder with an invalid delay, ttl, once, or validate value
  When push is called on a real builder
  Then it rejects with OASMockValidationError before any HTTP request
  */
  it.each<[string, (example: MockSDKAsyncEventExample) => Promise<string>, RegExp]>([
    ['invalid delay', (example) => example.withDelay('soon').push({}), /Invalid duration: soon/],
    ['invalid ttl', (example) => example.push({}, { ttl: '500ms' }), /ttl must|Invalid duration/],
    [
      'non-boolean once',
      (example) =>
        example.push({}, { once: 'yes' } as unknown as Parameters<typeof example.push>[1]),
      /Async example once must be a boolean/,
    ],
    [
      'non-boolean validate',
      (example) =>
        example.push({}, { validate: 'no' } as unknown as Parameters<typeof example.push>[1]),
      /Async example validate must be a boolean/,
    ],
  ])('should reject %s before HTTP', async (_name, call, message) => {
    const { example, fetchMock } = realEventExample();

    await expect(call(example)).rejects.toBeInstanceOf(OASMockValidationError);
    await expect(call(example)).rejects.toThrow(message);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  /*
  Scenario: Rejecting malformed pushOnce once options through the real SDK flow
  Given an event builder with a non-boolean once option
  When pushOnce is called on a real builder
  Then it rejects with OASMockValidationError before any HTTP request
  */
  it.each([
    'yes',
    1,
    null,
  ])('should reject malformed pushOnce once %s before HTTP', async (once) => {
    const { example, fetchMock } = realEventExample();

    await expect(
      example.pushOnce({}, { once } as unknown as Parameters<typeof example.pushOnce>[1])
    ).rejects.toBeInstanceOf(OASMockValidationError);
    expect(fetchMock).not.toHaveBeenCalled();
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
    expect(
      () =>
        new MockSDKAsyncExample(sdk as IAsyncExampleRegistrar, '/schema/user/updates', 'ws', {
          kind: 'interval',
          interval: 1000,
        })
    ).toThrow(OASMockValidationError);
  });

  /*
  Scenario: Rejecting invalid channel and protocol at direct construction
  Given an empty/whitespace channel or an unsupported protocol
  When an async example builder is constructed directly
  Then it throws OASMockValidationError
  */
  it.each<[string, string, 'ws' | 'http' | 'signalr']>([
    ['empty channel', '', 'ws'],
    ['whitespace channel', '   ', 'ws'],
    ['unsupported protocol', '/schema/user/updates', 'ftp' as 'ws'],
  ])('should reject %s', (_name, channel, protocol) => {
    expect(
      () =>
        new MockSDKAsyncExample(mockSdk, channel, protocol, {
          kind: 'interval',
          interval: 1000,
        })
    ).toThrow(OASMockValidationError);
    expect(
      () => new MockSDKAsyncEventExample(mockSdk, channel, protocol, { kind: 'event', name: 'x' })
    ).toThrow(OASMockValidationError);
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
    expect(
      () => new MockSDKAsyncExample(mockSdk, '/schema/user/updates', 'ws', trigger as never)
    ).toThrow(OASMockValidationError);
  });

  /*
  Scenario: Rejecting an interval trigger for the event example class
  Given an interval trigger passed to MockSDKAsyncEventExample
  When the event example is constructed directly
  Then it throws OASMockValidationError
  */
  it('should reject an interval trigger on the event example class', () => {
    expect(
      () =>
        new MockSDKAsyncEventExample(mockSdk, '/schema/user/updates', 'ws', {
          kind: 'interval',
          interval: 1000,
        })
    ).toThrow(OASMockValidationError);
  });
});

describe('MockSDKAsyncExample kind and unknown push options', () => {
  /*
  Scenario: Rejecting unknown async push options before registration
  Given event or interval push/pushOnce calls with an unknown option key
  When the builder method is called
  Then it rejects with OASMockValidationError naming the key and allowed keys
  */
  it.each<[string, () => MockSDKAsyncExample, 'push' | 'pushOnce']>([
    ['event push', () => eventExample('user.created'), 'push'],
    ['event pushOnce', () => eventExample('user.created'), 'pushOnce'],
    ['interval push', () => intervalExample(1000), 'push'],
  ])('should reject unknown push options for %s', async (_name, makeExample, method) => {
    const example = makeExample();
    const options = { typo: true } as unknown as Parameters<typeof example.push>[1];
    const result =
      method === 'push'
        ? example.push({ ok: true }, options)
        : (example as MockSDKAsyncEventExample).pushOnce({ ok: true }, options);

    await expect(result).rejects.toBeInstanceOf(OASMockValidationError);
    await expect(result).rejects.toThrow(
      /Unknown async push option key: "typo"\. Allowed keys: .*drop/
    );
    expect(mockAddAsyncExample).not.toHaveBeenCalled();
  });

  /*
  Scenario: Rejecting unknown push options with undefined values
  Given an async push option object with an unknown key mapped to undefined
  When push is called
  Then it rejects with OASMockValidationError before addAsyncExample
  */
  it('should reject unknown push options with undefined values', async () => {
    const example = eventExample('user.created');
    const options = { typo: undefined } as unknown as Parameters<typeof example.push>[1];

    await expect(example.push({}, options)).rejects.toBeInstanceOf(OASMockValidationError);
    expect(mockAddAsyncExample).not.toHaveBeenCalled();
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
    mockAddAsyncExample.mockResolvedValue('example-1');

    await makeExample().push({ ok: true });

    expect(firstAsyncExampleRequest().kind).toBe(kind);
  });
});
