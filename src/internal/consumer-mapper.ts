import { MockSDKConsumer } from '../async/mock-sdk-consumer';
import type { ConsumersResponse } from '../client/generated/types.gen';
import { CONSUMER_PROTOCOL_SET } from '../constants';
import { OASMockApiError } from '../errors';
import type { IConsumer, TConsumerProtocol } from '../types';
import { extractResponseArray } from './api-result';
import { isRecord } from './guards';
import type { IConsumerActions } from './ports';

type TServerConsumer = NonNullable<ConsumersResponse['consumers']>[number];

const CONSUMER_REQUIRED_FIELDS = ['connectionId', 'channel'] as const;

function parseConsumerRecord(item: unknown): TServerConsumer {
  if (!isRecord(item)) {
    throw new OASMockApiError({
      message: 'Malformed consumer record: expected an object',
      details: item,
    });
  }
  return item as TServerConsumer;
}

function parseConsumerIdentity(record: TServerConsumer): {
  connectionId: string;
  channel: string;
} {
  const parsed: Partial<Record<(typeof CONSUMER_REQUIRED_FIELDS)[number], string>> = {};
  for (const field of CONSUMER_REQUIRED_FIELDS) {
    const value = record[field];
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new OASMockApiError({
        message: `Malformed consumer record: ${field} must be a non-empty string`,
        details: record,
      });
    }
    parsed[field] = value;
  }
  return parsed as { connectionId: string; channel: string };
}

function parseConsumerProtocol(value: unknown, record: unknown): TConsumerProtocol {
  if (typeof value !== 'string' || !CONSUMER_PROTOCOL_SET.has(value)) {
    throw new OASMockApiError({
      message: 'Malformed consumer record: protocol must be "ws" or "signalr"',
      details: record,
    });
  }
  return value as TConsumerProtocol;
}

/**
 * Validates and maps one server consumer record into an SDK consumer wrapper.
 */
export function mapServerConsumer(sdk: IConsumerActions, item: unknown): IConsumer {
  const record = parseConsumerRecord(item);
  const { connectionId, channel } = parseConsumerIdentity(record);
  const protocol = parseConsumerProtocol(record.protocol, record);
  return new MockSDKConsumer({
    sdk,
    connectionId,
    channel,
    protocol,
    streams: record.streams,
    path: record.path,
  });
}

/**
 * Validates the consumer response container and maps every record.
 */
export function mapConsumerListResponse(sdk: IConsumerActions, response: unknown): IConsumer[] {
  const items = extractResponseArray(response, 'consumers', 'consumer list response');
  return items.map((item) => mapServerConsumer(sdk, item));
}
