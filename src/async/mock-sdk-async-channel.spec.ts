/*
Scenario: Async channel facade delegation
Given a MockSDK stub and an address
When channel trigger/push/sugar methods are called
Then they delegate to the SDK with the right parameters
*/

import { beforeEach, describe, expect, it } from 'vitest';
import { OASMockValidationError } from '../errors';
import type { IAsyncChannelActions } from '../index';
import { captureError, captureRejection } from '../test-support/errors';
import { MockSDKAsyncChannel } from './mock-sdk-async-channel';
import { MockSDKAsyncEventExample, MockSDKAsyncExample } from './mock-sdk-async-example';

const CHANNEL = '/schema/user/updates';

const pushCalls: Parameters<IAsyncChannelActions['pushToChannel']>[] = [];
const consumerListCalls: Parameters<IAsyncChannelActions['getConsumerList']>[] = [];
const stubSdk: IAsyncChannelActions = {
  addAsyncExample: async () => 'example-1',
  pushToChannel: async (...args) => {
    pushCalls.push(args);
  },
  getConsumerList: async (...args) => {
    consumerListCalls.push(args);
    return [];
  },
};

function createChannel(): MockSDKAsyncChannel {
  return new MockSDKAsyncChannel(stubSdk, CHANNEL, 'ws');
}

function expectValidationError(fn: () => unknown): void {
  expect(captureError(fn)).toBeInstanceOf(OASMockValidationError);
}

beforeEach(() => {
  pushCalls.length = 0;
  consumerListCalls.length = 0;
});

describe('MockSDKAsyncChannel', () => {
  const channel = createChannel();

  /*
  Scenario: Starting an event example builder
  Given the channel
  When onEvent is called
  Then returns an event example bound to the channel
  */
  it('should create an event example bound to the channel', () => {
    const example = channel.onEvent('user.created');

    expect(example).toBeInstanceOf(MockSDKAsyncEventExample);
  });

  /*
  Scenario: Starting an interval example builder
  Given the channel
  When onInterval is called with a duration string
  Then returns an interval example
  */
  it('should create an interval example', () => {
    const example = channel.onInterval('1s');

    expect(example).toBeInstanceOf(MockSDKAsyncExample);
    expect(example).not.toBeInstanceOf(MockSDKAsyncEventExample);
  });

  /*
  Scenario: Publishing a message through the channel
  Given the channel
  When push is called
  Then pushes a broadcast message via the SDK
  */
  it('should push a broadcast message', async () => {
    await channel.push({ kind: 'ping' });

    expect(pushCalls).toEqual([[CHANNEL, { payload: { kind: 'ping' } }]]);
  });

  /*
  Scenario: Forwarding push options through the channel
  Given the channel
  When push is called with delivery delay and target connection options
  Then pushes a broadcast message with the options and payload via the SDK
  */
  it('should forward push options', async () => {
    await channel.push({ kind: 'ping' }, { delay: 250, connectionId: 'conn-1' });

    expect(pushCalls).toEqual([
      [
        CHANNEL,
        {
          delay: 250,
          connectionId: 'conn-1',
          payload: { kind: 'ping' },
        },
      ],
    ]);
  });

  /*
  Scenario: Listing channel consumers
  Given the channel
  When getConsumerList is called
  Then delegates to the SDK with the channel filter
  */
  it('should list consumers scoped to the channel', async () => {
    await channel.getConsumerList();

    expect(consumerListCalls).toEqual([[CHANNEL]]);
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
    ['missing addAsyncExample', { pushToChannel: async () => {}, getConsumerList: async () => [] }],
    [
      'missing pushToChannel',
      { addAsyncExample: async () => 'example-1', getConsumerList: async () => [] },
    ],
    [
      'missing getConsumerList',
      { addAsyncExample: async () => 'example-1', pushToChannel: async () => {} },
    ],
    [
      'non-callable getConsumerList',
      {
        addAsyncExample: async () => 'example-1',
        pushToChannel: async () => {},
        getConsumerList: 'no',
      },
    ],
  ])('should reject %s actions', (_name, actions) => {
    expectValidationError(
      () =>
        // @ts-expect-error intentionally invalid runtime SDK actions
        new MockSDKAsyncChannel(actions, CHANNEL, 'ws')
    );
  });

  /*
  Scenario: Rejecting invalid channel addresses and protocols at construction
  Given an empty/whitespace address or an unsupported protocol
  When MockSDKAsyncChannel is constructed
  Then it throws OASMockValidationError
  */
  it.each<[string, string, unknown]>([
    ['empty address', '', 'ws'],
    ['whitespace address', '   ', 'ws'],
    ['unsupported protocol', CHANNEL, 'ftp'],
    ['empty protocol', CHANNEL, ''],
  ])('should reject %s', (_name, address, protocol) => {
    expectValidationError(
      () =>
        // @ts-expect-error intentionally invalid runtime protocol
        new MockSDKAsyncChannel(stubSdk, address, protocol)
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
    const error = await captureRejection(() => {
      // @ts-expect-error intentionally malformed runtime push options
      return createChannel().push({ kind: 'ping' }, options);
    });

    expect(error).toBeInstanceOf(OASMockValidationError);
    expect(pushCalls).toEqual([]);
  });
});
