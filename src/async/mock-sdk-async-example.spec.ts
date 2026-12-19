/*
Scenario: Building async examples with event/interval triggers
Given a MockSDK stub and a channel
When event/interval builders are chained with conditions, delay, and options
Then addAsyncExample is called with mapped async params
*/

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockSDK } from '../mock-sdk';
import { type IAsyncExampleRequest, SDKEvent, type TAsyncConditions } from '../types';
import { MockSDKAsyncEventExample, MockSDKAsyncExample } from './mock-sdk-async-example';

const mockAddAsyncExample = vi.fn<MockSDK['addAsyncExample']>();
const mockSdk = { addAsyncExample: mockAddAsyncExample } as unknown as MockSDK;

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
  Scenario: Delaying emission
  Given an event example
  When withDelay and push are called
  Then the delay is parsed to milliseconds
  */
  it('should parse delay to milliseconds', async () => {
    const example = eventExample('user.created').withDelay('1s');
    mockAddAsyncExample.mockResolvedValue('example-1');

    await example.push({});

    expect(firstAsyncExampleRequest().delay).toBe(1000);
  });

  /*
  Scenario: Deferring invalid delay validation until push
  Given an event example configured with an invalid delay duration
  When withDelay is called and then push is attempted
  Then withDelay does not throw and push rejects before registering
  */
  it('should defer invalid delay validation until push', async () => {
    const example = eventExample('user.created');
    expect(() => example.withDelay('soon')).not.toThrow();

    await expect(example.push({})).rejects.toThrow('Invalid duration: soon');
    expect(mockAddAsyncExample).not.toHaveBeenCalled();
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
