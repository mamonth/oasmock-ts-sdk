/*
Scenario: Async channel facade delegation
Given a MockSDK stub and an address
When channel trigger/push/sugar methods are called
Then they delegate to the SDK with the right parameters
*/

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OASMockValidationError } from '../errors';
import type { IAsyncChannelActions } from '../internal/ports';
import { MockSDKAsyncChannel } from './mock-sdk-async-channel';

const mockAddAsyncExample = vi.fn<IAsyncChannelActions['addAsyncExample']>();
const mockPushToChannel = vi.fn<IAsyncChannelActions['pushToChannel']>();
const mockFireEvent = vi.fn<IAsyncChannelActions['fireEvent']>();
const mockGetConsumerList = vi.fn<IAsyncChannelActions['getConsumerList']>();
const mockSdk: IAsyncChannelActions = {
  addAsyncExample: mockAddAsyncExample,
  pushToChannel: mockPushToChannel,
  fireEvent: mockFireEvent,
  getConsumerList: mockGetConsumerList,
};

describe('MockSDKAsyncChannel', () => {
  const channel = new MockSDKAsyncChannel(mockSdk, '/schema/user/updates', 'ws');

  beforeEach(() => {
    vi.clearAllMocks();
  });

  /*
  Scenario: Starting an event example builder
  Given the channel
  When onEvent is called
  Then returns an event example bound to the channel
  */
  it('should create an event example bound to the channel', () => {
    const example = channel.onEvent('user.created');

    expect(example).toBeDefined();
    expect(typeof example.push).toBe('function');
    expect(typeof example.pushOnce).toBe('function');
    expect(typeof example.withDelay).toBe('function');
  });

  /*
  Scenario: Starting an interval example builder
  Given the channel
  When onInterval is called with a duration string
  Then returns an interval example
  */
  it('should create an interval example', () => {
    const example = channel.onInterval('1s');

    expect(example).toBeDefined();
    expect(typeof example.push).toBe('function');
    expect(typeof example.withConditions).toBe('function');
  });

  /*
  Scenario: Publishing a message through the channel
  Given the channel
  When push is called
  Then pushes a broadcast message via the SDK
  */
  it('should push a broadcast message', async () => {
    mockPushToChannel.mockResolvedValue(undefined);

    await channel.push({ kind: 'ping' });

    expect(mockPushToChannel).toHaveBeenCalledWith('/schema/user/updates', {
      payload: { kind: 'ping' },
    });
  });

  /*
  Scenario: Forwarding push options through the channel
  Given the channel
  When push is called with delivery delay and target connection options
  Then pushes a broadcast message with the options and payload via the SDK
  */
  it('should forward push options', async () => {
    mockPushToChannel.mockResolvedValue(undefined);

    await channel.push({ kind: 'ping' }, { delay: 250, connectionId: 'conn-1' });

    expect(mockPushToChannel).toHaveBeenCalledWith('/schema/user/updates', {
      delay: 250,
      connectionId: 'conn-1',
      payload: { kind: 'ping' },
    });
  });

  /*
  Scenario: Firing an event through the channel sugar
  Given the channel
  When fireEvent is called
  Then delegates to the SDK
  */
  it('should delegate fireEvent to the SDK', async () => {
    mockFireEvent.mockResolvedValue(undefined);

    await channel.fireEvent('user.created', { payload: { n: 1 } });

    expect(mockFireEvent).toHaveBeenCalledWith('user.created', { payload: { n: 1 } });
  });

  /*
  Scenario: Listing channel consumers
  Given the channel
  When getConsumerList is called
  Then delegates to the SDK with the channel filter
  */
  it('should list consumers scoped to the channel', async () => {
    mockGetConsumerList.mockResolvedValue([]);

    await channel.getConsumerList();

    expect(mockGetConsumerList).toHaveBeenCalledWith('/schema/user/updates');
  });
});

describe('MockSDKAsyncChannel validation', () => {
  /*
  Scenario: Rejecting invalid SDK actions at construction
  Given an actions dependency missing callable required methods
  When MockSDKAsyncChannel is constructed
  Then it throws OASMockValidationError
  */
  it.each<[string, unknown]>([
    ['null actions', null],
    ['empty actions object', {}],
    [
      'missing addAsyncExample',
      { pushToChannel: vi.fn(), fireEvent: vi.fn(), getConsumerList: vi.fn() },
    ],
    [
      'missing pushToChannel',
      { addAsyncExample: vi.fn(), fireEvent: vi.fn(), getConsumerList: vi.fn() },
    ],
    [
      'missing fireEvent',
      { addAsyncExample: vi.fn(), pushToChannel: vi.fn(), getConsumerList: vi.fn() },
    ],
    [
      'missing getConsumerList',
      { addAsyncExample: vi.fn(), pushToChannel: vi.fn(), fireEvent: vi.fn() },
    ],
    [
      'non-callable fireEvent',
      {
        addAsyncExample: vi.fn(),
        pushToChannel: vi.fn(),
        fireEvent: 'no',
        getConsumerList: vi.fn(),
      },
    ],
  ])('should reject %s actions', (_name, actions) => {
    expect(
      () => new MockSDKAsyncChannel(actions as IAsyncChannelActions, '/schema/user/updates', 'ws')
    ).toThrow(OASMockValidationError);
  });

  /*
  Scenario: Rejecting invalid channel addresses and protocols at construction
  Given an empty/whitespace address or an unsupported protocol
  When MockSDKAsyncChannel is constructed
  Then it throws OASMockValidationError
  */
  it.each<[string, string, 'ws' | 'http' | 'signalr']>([
    ['empty address', '', 'ws'],
    ['whitespace address', '   ', 'ws'],
    ['unsupported protocol', '/schema/user/updates', 'ftp' as 'ws'],
    ['empty protocol', '/schema/user/updates', '' as 'ws'],
  ])('should reject %s', (_name, address, protocol) => {
    expect(() => new MockSDKAsyncChannel(mockSdk, address, protocol)).toThrow(
      OASMockValidationError
    );
  });

  /*
  Scenario: Rejecting malformed channel push options
  Given null, array, string, or numeric options
  When channel.push is called
  Then it rejects with OASMockValidationError without delegating to the SDK
  */
  it.each<[string, unknown]>([
    ['null', null],
    ['array', []],
    ['string', 'options'],
    ['number', 1],
  ])('push should reject %s options', async (_name, options) => {
    const channel = new MockSDKAsyncChannel(mockSdk, '/schema/user/updates', 'ws');

    await expect(
      channel.push({ kind: 'ping' }, options as Parameters<typeof channel.push>[1])
    ).rejects.toBeInstanceOf(OASMockValidationError);
    expect(mockPushToChannel).not.toHaveBeenCalled();
  });
});
