/*
Scenario: Building async examples with event/interval triggers
Given a MockSDK stub and a channel
When event/interval builders are chained with conditions, delay, and options
Then addAsyncExample is called with mapped async params
*/

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockSDK } from './mock-sdk';
import { MockSDKAsyncEventExample, MockSDKAsyncExample } from './mock-sdk-async-example';
import { type IAsyncExampleRequest, SDKEvent } from './types';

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
  Then once is true
  */
  it('should register a one-shot example via pushOnce', async () => {
    const example = eventExample('user.created');
    mockAddAsyncExample.mockResolvedValue('example-1');

    await example.pushOnce({ hello: true }, { ttl: '10s' });

    const params = firstAsyncExampleRequest();
    expect(params.once).toBe(true);
    expect(params.ttl).toBe(10);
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
  Scenario: Resolving ttl durations
  Given an event example
  When push is called with a ttl string
  Then ttl is converted to whole seconds
  */
  it('should resolve ttl durations', async () => {
    const example = eventExample('user.created');
    mockAddAsyncExample.mockResolvedValue('example-1');

    await example.push({}, { ttl: '10s', validate: false });

    const params = firstAsyncExampleRequest();
    expect(params.ttl).toBe(10);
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
  Scenario: Rejecting reply contexts on event examples
  Given a concrete event example with a reply-context condition
  When push is called
  Then throws before calling the server
  */
  it('should reject reply contexts on event examples', async () => {
    const example = eventExample('user.created').withConditions({
      '{$message.payload.kind}': 'ping',
    });

    await expect(example.push({})).rejects.toThrow('Event examples cannot mix reply contexts');
    expect(mockAddAsyncExample).not.toHaveBeenCalled();
  });

  /*
  Scenario: Rejecting templated event identity values
  Given an event example whose identity value contains a template
  When push is called
  Then throws before calling the server
  */
  it('should reject templated event identity values', async () => {
    const example = eventExample('order-{$state.tenant}');

    await expect(example.push({})).rejects.toThrow(
      'Event name must be a literal string without {$...} templates'
    );
    expect(mockAddAsyncExample).not.toHaveBeenCalled();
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
  Then addAsyncExample is called with the interval
  */
  it('should register a periodic example', async () => {
    const example = intervalExample(1000);
    mockAddAsyncExample.mockResolvedValue('example-2');

    const id = await example.push({ ping: 'pong' }, { ttl: '10s', validate: false });

    expect(id).toBe('example-2');
    const params = firstAsyncExampleRequest();
    expect(params.interval).toBe(1000);
    expect(params.ttl).toBe(10);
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
