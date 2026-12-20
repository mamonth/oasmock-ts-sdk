import { OASMockValidationError } from '../errors';
import { assertRequiredString, isRecord } from '../internal/guards';
import type { IConsumerActions } from '../internal/ports';
import {
  validateConsumerActions,
  validateConsumerProtocol,
  validateOptionalString,
} from '../internal/validation';
import type { IConsumer, IConsumerStream, IDisconnectOptions, TConsumerProtocol } from '../types';

const CONSUMER_STREAM_STRING_FIELDS = ['connectionId', 'invocationId', 'streamId'] as const;

function validateConsumerStreams(value: unknown): IConsumerStream[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    throw new OASMockValidationError({ message: 'Consumer streams must be an array' });
  }
  for (const [index, stream] of value.entries()) {
    if (!isRecord(stream)) {
      throw new OASMockValidationError({
        message: `Consumer stream at index ${index} must be a non-null object`,
      });
    }
    for (const field of CONSUMER_STREAM_STRING_FIELDS) {
      const fieldValue = stream[field];
      if (fieldValue !== undefined && typeof fieldValue !== 'string') {
        throw new OASMockValidationError({
          message: `Consumer stream at index ${index} field "${field}" must be a string`,
        });
      }
    }
  }
  return value as IConsumerStream[];
}

/**
 * Collaborators and record fields used to construct a consumer wrapper.
 */
export interface IMockSDKConsumerInit {
  sdk: IConsumerActions;
  connectionId: string;
  channel: string;
  protocol?: TConsumerProtocol;
  streams?: IConsumerStream[];
  path?: string;
}

/**
 * A connected async consumer with SDK-backed convenience actions.
 * Returned by MockSDK.getConsumerList()/IAsyncChannel.getConsumerList();
 * reflects the state at the time the list was fetched.
 *
 * Prefer factory methods (`MockSDK.getConsumerList()`,
 * `IAsyncChannel.getConsumerList()`, `MockSDK.asyncConsumers.getList()`);
 * direct construction is low-level and unsupported for most callers. Exported
 * for backward compatibility.
 */
export class MockSDKConsumer implements IConsumer {
  readonly connectionId: string;
  readonly channel: string;
  readonly protocol: TConsumerProtocol;
  readonly streams?: IConsumerStream[];
  readonly path?: string;
  private readonly sdk: IConsumerActions;

  /**
   * Low-level constructor. Prefer `MockSDK.getConsumerList()`,
   * `IAsyncChannel.getConsumerList()`, or `MockSDK.asyncConsumers.getList()`;
   * direct construction is low-level and unsupported for most callers.
   */
  constructor(init: IMockSDKConsumerInit);
  /**
   * @deprecated Pass an options object instead:
   * `new MockSDKConsumer({ sdk, connectionId, channel, protocol, streams, path })`.
   * Prefer the SDK consumer-list factory methods over direct construction.
   */
  constructor(
    sdk: IConsumerActions,
    connectionId: string,
    channel: string,
    protocol?: TConsumerProtocol,
    streams?: IConsumerStream[],
    path?: string
  );
  constructor(
    initOrSdk: IMockSDKConsumerInit | IConsumerActions,
    connectionId?: string,
    channel?: string,
    protocol?: TConsumerProtocol,
    streams?: IConsumerStream[],
    path?: string
  ) {
    const init: IMockSDKConsumerInit =
      isRecord(initOrSdk) && 'sdk' in initOrSdk
        ? (initOrSdk as unknown as IMockSDKConsumerInit)
        : {
            sdk: initOrSdk as IConsumerActions,
            connectionId: connectionId as string,
            channel: channel as string,
            protocol,
            streams,
            path,
          };
    this.sdk = validateConsumerActions(init.sdk);
    this.connectionId = assertRequiredString(
      init.connectionId,
      'Consumer connectionId must be a non-empty string'
    );
    this.channel = assertRequiredString(
      init.channel,
      'Consumer channel must be a non-empty string'
    );
    this.protocol = init.protocol === undefined ? 'ws' : validateConsumerProtocol(init.protocol);
    this.path = validateOptionalString(init.path, 'Consumer path');
    this.streams = validateConsumerStreams(init.streams);
  }

  /**
   * Force-disconnects this consumer.
   */
  disconnect(options?: IDisconnectOptions): Promise<void> {
    return this.sdk.disconnectConsumer(this.connectionId, options);
  }

  /**
   * Pushes a message to this consumer only.
   */
  push(payload: unknown): Promise<void> {
    return this.sdk.pushToChannel(this.channel, { connectionId: this.connectionId, payload });
  }
}
