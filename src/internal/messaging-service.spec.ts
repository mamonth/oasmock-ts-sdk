/*
Scenario: Validating and delegating messaging endpoints
Given a mocked HTTP client
When messaging operations run
Then validation, request shaping, error wrapping, and consumer mapping are enforced
*/

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MockSDKConsumer } from '../async/mock-sdk-consumer';
import { OASMockApiError, OASMockValidationError } from '../errors';
import { MessagingService } from './messaging-service';

type TMessagingClient = ConstructorParameters<typeof MessagingService>[0];

const client = {
  fireEvent: vi.fn(),
  postMessage: vi.fn(),
  listConsumers: vi.fn(),
  disconnectConsumer: vi.fn(),
};

function service(): MessagingService {
  return new MessagingService(client as unknown as TMessagingClient);
}

beforeEach(() => {
  for (const call of Object.values(client)) call.mockReset();
});

describe('MessagingService.fireEvent', () => {
  /*
  Scenario: Firing an event with default and explicit options
  Given valid event options with payload, delay, and global flags
  When fireEvent runs
  Then the client receives mapped options including the default global flag
  */
  it('should send the default global broadcast', async () => {
    client.fireEvent.mockResolvedValue({ success: true });

    await service().fireEvent('user.created', { payload: { id: 1 } });

    expect(client.fireEvent).toHaveBeenCalledWith({
      name: 'user.created',
      payload: { id: 1 },
      global: true,
    });
  });

  it('should map explicit delay and global options', async () => {
    client.fireEvent.mockResolvedValue({ success: true });

    await service().fireEvent('user.created', { delay: '250ms', global: false });

    expect(client.fireEvent).toHaveBeenCalledWith({
      name: 'user.created',
      delay: 250,
      global: false,
    });
  });

  /*
  Scenario: Rejecting malformed fireEvent inputs before HTTP
  Given empty names, malformed options, payloads, or global flags
  When fireEvent runs
  Then it rejects with OASMockValidationError without calling the client
  */
  it.each<[string, string, unknown]>([
    ['empty name', '', {}],
    ['null options', 'user.created', null],
    ['array payload', 'user.created', { payload: [] }],
    ['string payload', 'user.created', { payload: 'x' }],
    ['non-boolean global', 'user.created', { global: 'yes' }],
    ['unknown option key', 'user.created', { typo: true }],
    ['unknown option key with undefined value', 'user.created', { typo: undefined }],
  ])('should reject %s fireEvent input', async (_name, event, options) => {
    await expect(
      service().fireEvent(event, options as Parameters<MessagingService['fireEvent']>[1])
    ).rejects.toBeInstanceOf(OASMockValidationError);
    expect(client.fireEvent).not.toHaveBeenCalled();
  });

  /*
  Scenario: Wrapping a failed fireEvent action
  Given an action response with success false
  When fireEvent runs
  Then it throws OASMockApiError with the fire-event message
  */
  it('should wrap failed fire actions', async () => {
    client.fireEvent.mockResolvedValue({ success: false });

    await expect(service().fireEvent('user.created')).rejects.toMatchObject({
      message: 'Failed to fire event',
    });
  });
});

describe('MessagingService.pushToChannel', () => {
  /*
  Scenario: Pushing a message to a channel
  Given a channel and options with connection ID, payload, and delay
  When pushToChannel runs
  Then the client receives every provided field
  */
  it('should forward channel, connection, payload, and delay', async () => {
    client.postMessage.mockResolvedValue({ success: true });

    await service().pushToChannel('/ch', {
      connectionId: 'conn-1',
      payload: [1, 2, 3],
      delay: 50,
    });

    expect(client.postMessage).toHaveBeenCalledWith({
      channel: '/ch',
      connectionId: 'conn-1',
      payload: [1, 2, 3],
      delay: 50,
    });
  });

  /*
  Scenario: Rejecting malformed push inputs before HTTP
  Given empty channels, malformed options, or empty connection IDs
  When pushToChannel runs
  Then it rejects with OASMockValidationError without calling the client
  */
  it.each<[string, string, unknown]>([
    ['empty channel', '', {}],
    ['null options', '/ch', null],
    ['empty connection ID', '/ch', { connectionId: '' }],
    ['non-string connection ID', '/ch', { connectionId: 1 }],
    ['unknown option key', '/ch', { typo: true }],
    ['unknown option key with undefined value', '/ch', { typo: undefined }],
  ])('should reject %s push input', async (_name, channel, options) => {
    await expect(
      service().pushToChannel(channel, options as Parameters<MessagingService['pushToChannel']>[1])
    ).rejects.toBeInstanceOf(OASMockValidationError);
    expect(client.postMessage).not.toHaveBeenCalled();
  });

  /*
  Scenario: Wrapping a failed push action
  Given an action response with success false
  When pushToChannel runs
  Then it throws OASMockApiError with the push-message message
  */
  it('should wrap failed push actions', async () => {
    client.postMessage.mockResolvedValue({ success: false });

    await expect(service().pushToChannel('/ch')).rejects.toMatchObject({
      message: 'Failed to push message',
    });
  });
});

describe('MessagingService consumers', () => {
  /*
  Scenario: Listing and mapping consumers
  Given a valid consumer list response
  When getConsumerList runs
  Then it returns consumer wrappers bound to the SDK
  */
  it('should map consumers and forward the optional channel filter', async () => {
    client.listConsumers.mockResolvedValue({
      consumers: [
        {
          connectionId: 'conn-1',
          channel: '/ch',
          protocol: 'signalr',
          streams: [{ streamId: 's1' }],
          path: '/hub/ws/account/a',
        },
      ],
    });

    const result = await service().getConsumerList('/ch');

    expect(client.listConsumers).toHaveBeenCalledWith('/ch');
    expect(result).toHaveLength(1);
    expect(result[0]).toBeInstanceOf(MockSDKConsumer);
    expect(result[0]).toMatchObject({
      connectionId: 'conn-1',
      channel: '/ch',
      protocol: 'signalr',
      path: '/hub/ws/account/a',
    });
  });

  /*
  Scenario: Rejecting malformed consumer list inputs and responses
  Given an empty channel filter or malformed response containers
  When getConsumerList runs
  Then validation rejects before HTTP or malformed responses reject with API errors
  */
  it('should reject an empty channel filter before HTTP', async () => {
    await expect(service().getConsumerList('   ')).rejects.toBeInstanceOf(OASMockValidationError);
    expect(client.listConsumers).not.toHaveBeenCalled();
  });

  it.each<[string, unknown]>([
    ['null response', null],
    ['non-array consumers', { consumers: {} }],
    ['malformed consumer item', { consumers: [null] }],
  ])('should reject %s consumer responses', async (_name, response) => {
    client.listConsumers.mockResolvedValue(response);

    await expect(service().getConsumerList()).rejects.toBeInstanceOf(OASMockApiError);
  });

  /*
  Scenario: Disconnecting a consumer with optional close controls
  Given a connection ID and optional code, reason, and abrupt flags
  When disconnectConsumer runs
  Then the compressed query is sent and failures are wrapped
  */
  it('should forward close controls and omit an empty query', async () => {
    client.disconnectConsumer.mockResolvedValue({ success: true });

    await service().disconnectConsumer('conn-1');
    expect(client.disconnectConsumer).toHaveBeenLastCalledWith('conn-1', undefined);

    await service().disconnectConsumer('conn-1', { code: 1000, reason: 'bye', abrupt: true });
    expect(client.disconnectConsumer).toHaveBeenLastCalledWith('conn-1', {
      code: 1000,
      reason: 'bye',
      abrupt: true,
    });
  });

  /*
  Scenario: Rejecting malformed disconnect inputs immediately
  Given malformed ID, options, code, reason, or abrupt fields
  When disconnectConsumer runs
  Then it rejects with OASMockValidationError without calling HTTP
  */
  it.each<[string, string, unknown]>([
    ['empty connection ID', '', {}],
    ['null options', 'conn-1', null],
    ['fractional code', 'conn-1', { code: 1.5 }],
    ['non-string reason', 'conn-1', { reason: 1 }],
    ['non-boolean abrupt', 'conn-1', { abrupt: 'yes' }],
    ['unknown option key', 'conn-1', { typo: true }],
    ['unknown option key with undefined value', 'conn-1', { typo: undefined }],
  ])('should reject %s disconnect input', async (_name, connectionId, options) => {
    await expect(
      service().disconnectConsumer(
        connectionId,
        options as Parameters<MessagingService['disconnectConsumer']>[1]
      )
    ).rejects.toBeInstanceOf(OASMockValidationError);
    expect(client.disconnectConsumer).not.toHaveBeenCalled();
  });
});
