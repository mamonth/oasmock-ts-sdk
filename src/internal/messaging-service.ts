import type { HttpClient } from '../client/http';
import { OASMockValidationError } from '../errors';
import type {
  IConsumer,
  IDisconnectOptions,
  IFireEventOptions,
  IPushMessageOptions,
} from '../types';
import { assertActionSuccess } from './api-result';
import { mapConsumerListResponse } from './consumer-mapper';
import { resolveDeliveryDelayMs } from './duration';
import { assertKnownKeys, assertRecord, assertRequiredString, isRecord } from './guards';

type TMessagingClient = Pick<
  HttpClient,
  'fireEvent' | 'postMessage' | 'listConsumers' | 'disconnectConsumer'
>;

const EVENT_OPTION_KEYS = ['payload', 'delay', 'global'] as const;
const PUSH_OPTION_KEYS = ['connectionId', 'payload', 'delay'] as const;
const DISCONNECT_OPTION_KEYS = ['code', 'reason', 'abrupt'] as const;

/**
 * Owns event firing, channel pushes, and consumer listing/disconnect calls.
 */
export class MessagingService {
  constructor(private readonly client: TMessagingClient) {}

  /**
   * Fires a named event, broadcasting it over all loaded schemas by default.
   */
  async fireEvent(name: string, options: IFireEventOptions = {}): Promise<void> {
    assertRequiredString(name, 'Event name is required');
    const opts = assertRecord<IFireEventOptions>(options, 'Event options');
    assertKnownKeys(
      opts as unknown as Record<string, unknown>,
      EVENT_OPTION_KEYS,
      'event option key'
    );
    if (opts.payload !== undefined && !isRecord(opts.payload)) {
      throw new OASMockValidationError({ message: 'Event payload must be a non-null object' });
    }
    if (opts.global !== undefined && typeof opts.global !== 'boolean') {
      throw new OASMockValidationError({ message: 'Event global option must be a boolean' });
    }
    const response = await this.client.fireEvent({
      name,
      ...(opts.payload !== undefined ? { payload: opts.payload } : {}),
      ...(opts.delay !== undefined ? { delay: resolveDeliveryDelayMs(opts.delay) } : {}),
      ...(opts.global !== undefined ? { global: opts.global } : { global: true }),
    });
    assertActionSuccess(response, 'Failed to fire event');
  }

  /**
   * Pushes a message to channel consumers (targeted or broadcast).
   */
  async pushToChannel(channel: string, options: IPushMessageOptions = {}): Promise<void> {
    assertRequiredString(channel, 'Channel is required');
    const opts = assertRecord<IPushMessageOptions>(options, 'Push message options');
    assertKnownKeys(
      opts as unknown as Record<string, unknown>,
      PUSH_OPTION_KEYS,
      'push message option key'
    );
    if (opts.connectionId !== undefined) {
      assertRequiredString(opts.connectionId, 'Connection ID must be a non-empty string');
    }
    const response = await this.client.postMessage({
      channel,
      ...(opts.connectionId !== undefined ? { connectionId: opts.connectionId } : {}),
      ...(opts.payload !== undefined
        ? { payload: opts.payload as Parameters<HttpClient['postMessage']>[0]['payload'] }
        : {}),
      ...(opts.delay !== undefined ? { delay: resolveDeliveryDelayMs(opts.delay) } : {}),
    });
    assertActionSuccess(response, 'Failed to push message');
  }

  /**
   * Lists the currently connected consumers, optionally filtered by channel.
   */
  async getConsumerList(channel?: string): Promise<IConsumer[]> {
    if (channel !== undefined) {
      assertRequiredString(channel, 'Channel must be a non-empty string');
    }
    const response = await this.client.listConsumers(channel);
    return mapConsumerListResponse(this, response);
  }

  /**
   * Force-disconnects a consumer, with optional close control.
   */
  async disconnectConsumer(connectionId: string, options: IDisconnectOptions = {}): Promise<void> {
    assertRequiredString(connectionId, 'Connection ID is required');
    const opts = assertRecord<IDisconnectOptions>(options, 'Disconnect options');
    assertKnownKeys(
      opts as unknown as Record<string, unknown>,
      DISCONNECT_OPTION_KEYS,
      'disconnect option key'
    );
    if (opts.code !== undefined && !Number.isInteger(opts.code)) {
      throw new OASMockValidationError({ message: 'Disconnect code must be an integer' });
    }
    if (opts.reason !== undefined && typeof opts.reason !== 'string') {
      throw new OASMockValidationError({ message: 'Disconnect reason must be a string' });
    }
    if (opts.abrupt !== undefined && typeof opts.abrupt !== 'boolean') {
      throw new OASMockValidationError({ message: 'Disconnect abrupt option must be a boolean' });
    }
    const query = {
      ...(opts.code !== undefined ? { code: opts.code } : {}),
      ...(opts.reason !== undefined ? { reason: opts.reason } : {}),
      ...(opts.abrupt !== undefined ? { abrupt: opts.abrupt } : {}),
    };
    const response = await this.client.disconnectConsumer(
      connectionId,
      Object.keys(query).length > 0 ? query : undefined
    );
    assertActionSuccess(response, `Failed to disconnect consumer: ${connectionId}`);
  }
}
