/*
Scenario: Constructing async consumer wrappers
Given an SDK stub and consumer record fields
When MockSDKConsumer is constructed with options or legacy positional arguments
Then fields, default protocol, and delegated actions behave consistently
*/

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OASMockValidationError } from '../errors';
import type { IConsumerActions, IMockSDKConsumerInit } from '../index';
import { captureError } from '../test-support/errors';
import { MockSDKConsumer } from './mock-sdk-consumer';

const mockDisconnectConsumer = vi.fn<IConsumerActions['disconnectConsumer']>();
const mockPushToChannel = vi.fn<IConsumerActions['pushToChannel']>();
const mockSdk: IConsumerActions = {
  disconnectConsumer: mockDisconnectConsumer,
  pushToChannel: mockPushToChannel,
};

const validInit: IMockSDKConsumerInit = {
  sdk: mockSdk,
  connectionId: 'conn-1',
  channel: '/ch',
};

function expectValidationError(fn: () => unknown): void {
  expect(captureError(fn)).toBeInstanceOf(OASMockValidationError);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('MockSDKConsumer', () => {
  /*
  Scenario: Constructing a consumer from an options object
  Given an options object with connection, channel, protocol, streams, and path
  When MockSDKConsumer is constructed
  Then all record fields are exposed
  */
  it('should construct from an options object', () => {
    const init: IMockSDKConsumerInit = {
      ...validInit,
      connectionId: 'conn-1',
      channel: '/qoden/OpenOrders',
      protocol: 'signalr',
      streams: [{ streamId: 's1' }],
      path: '/qoden/ws/account/qa-A',
    };

    const consumer = new MockSDKConsumer(init);

    expect(consumer).toMatchObject({
      connectionId: 'conn-1',
      channel: '/qoden/OpenOrders',
      protocol: 'signalr',
      streams: [{ streamId: 's1' }],
      path: '/qoden/ws/account/qa-A',
    });
  });

  /*
  Scenario: Constructing a consumer with the deprecated positional signature
  Given positional SDK, connectionId, channel, protocol, streams, and path arguments
  When MockSDKConsumer is constructed
  Then the same fields are populated for backward compatibility
  */
  it('should construct with the deprecated positional signature', () => {
    const consumer = new MockSDKConsumer(
      mockSdk,
      'conn-2',
      '/ch',
      'signalr',
      [{ connectionId: 'conn-2' }],
      '/hub/ws/account/qa-B'
    );

    expect(consumer).toMatchObject({
      connectionId: 'conn-2',
      channel: '/ch',
      protocol: 'signalr',
      streams: [{ connectionId: 'conn-2' }],
      path: '/hub/ws/account/qa-B',
    });
  });

  /*
  Scenario: Defaulting the positional consumer protocol to ws
  Given positional arguments without a protocol
  When MockSDKConsumer is constructed
  Then protocol defaults to ws
  */
  it('should default positional protocol to ws', () => {
    const consumer = new MockSDKConsumer(mockSdk, 'conn-3', '/ch');
    expect(consumer.protocol).toBe('ws');
  });

  /*
  Scenario: Delegating consumer convenience actions to the SDK
  Given a constructed consumer
  When disconnect and push are called
  Then the corresponding SDK methods receive the consumer identifiers
  */
  it('should delegate disconnect and push to the SDK', async () => {
    mockDisconnectConsumer.mockResolvedValue(undefined);
    mockPushToChannel.mockResolvedValue(undefined);
    const consumer = new MockSDKConsumer(validInit);

    await consumer.disconnect({ code: 1000 });
    await consumer.push({ ok: true });

    expect(mockDisconnectConsumer).toHaveBeenCalledWith('conn-1', { code: 1000 });
    expect(mockPushToChannel).toHaveBeenCalledWith('/ch', {
      connectionId: 'conn-1',
      payload: { ok: true },
    });
  });
});

describe('MockSDKConsumer validation', () => {
  /*
  Scenario: Rejecting invalid SDK actions at construction
  Given an options object or positional SDK whose actions port is missing callable methods
  When MockSDKConsumer is constructed
  Then it throws OASMockValidationError
  */
  it.each<[string, unknown]>([
    ['null actions', null],
    ['empty actions object', {}],
    ['missing pushToChannel', { disconnectConsumer: vi.fn() }],
    ['non-callable disconnectConsumer', { disconnectConsumer: 'no', pushToChannel: vi.fn() }],
    ['non-callable pushToChannel', { disconnectConsumer: vi.fn(), pushToChannel: 1 }],
  ])('should reject %s in options', (_name, sdk) => {
    expectValidationError(
      () =>
        // @ts-expect-error intentionally invalid runtime SDK actions
        new MockSDKConsumer({ ...validInit, sdk })
    );
  });

  /*
  Scenario: Rejecting invalid SDK actions in the positional signature
  Given positional arguments whose SDK actions port is missing a required callable
  When MockSDKConsumer is constructed
  Then it throws OASMockValidationError
  */
  it('should reject invalid actions passed positionally', () => {
    expectValidationError(
      () =>
        // @ts-expect-error intentionally incomplete runtime SDK actions
        new MockSDKConsumer({ disconnectConsumer: vi.fn() }, 'conn-1', '/ch')
    );
  });

  /*
  Scenario: Rejecting invalid consumer identifiers
  Given an empty, whitespace, or non-string connectionId or channel
  When MockSDKConsumer is constructed
  Then it throws OASMockValidationError
  */
  it.each<[string, Partial<Record<'connectionId' | 'channel', unknown>>]>([
    ['empty connectionId', { connectionId: '' }],
    ['whitespace connectionId', { connectionId: '   ' }],
    ['non-string connectionId', { connectionId: 1 }],
    ['empty channel', { channel: '' }],
    ['whitespace channel', { channel: '  ' }],
    ['non-string channel', { channel: null }],
  ])('should reject %s', (_name, fields) => {
    expectValidationError(
      () =>
        // @ts-expect-error intentionally invalid runtime identifiers
        new MockSDKConsumer({ ...validInit, ...fields })
    );
  });

  /*
  Scenario: Rejecting invalid consumer protocols
  Given a protocol outside ws/signalr
  When MockSDKConsumer is constructed
  Then it throws OASMockValidationError
  */
  it.each<[string, unknown]>([
    ['http protocol', 'http'],
    ['empty protocol', ''],
    ['null protocol', null],
    ['numeric protocol', 1],
  ])('should reject %s', (_name, protocol) => {
    expectValidationError(
      () =>
        // @ts-expect-error intentionally invalid runtime protocol
        new MockSDKConsumer({ ...validInit, protocol })
    );
  });

  /*
  Scenario: Rejecting a non-string consumer path
  Given a defined path that is not a string
  When MockSDKConsumer is constructed
  Then it throws OASMockValidationError
  */
  it.each<[string, unknown]>([
    ['numeric path', 1],
    ['null path', null],
    ['object path', {}],
  ])('should reject %s', (_name, path) => {
    expectValidationError(
      () =>
        // @ts-expect-error intentionally invalid runtime path
        new MockSDKConsumer({ ...validInit, path })
    );
  });

  /*
  Scenario: Rejecting malformed consumer streams
  Given streams that are not an array or contain malformed entries
  When MockSDKConsumer is constructed
  Then it throws OASMockValidationError
  */
  it.each<[string, unknown]>([
    ['non-array streams', {}],
    ['string streams', 'streams'],
    ['null stream entry', [null]],
    ['primitive stream entry', ['stream']],
    ['array stream entry', [[]]],
    ['non-string stream field', [{ streamId: 1 }]],
    ['null stream field', [{ connectionId: null }]],
  ])('should reject %s', (_name, streams) => {
    expectValidationError(
      () =>
        // @ts-expect-error intentionally invalid runtime streams
        new MockSDKConsumer({ ...validInit, streams })
    );
  });
});
