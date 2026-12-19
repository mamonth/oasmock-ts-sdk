import type { MockSDK } from '../mock-sdk';
import type { IConsumer, IConsumerStream, IDisconnectOptions, TConsumerProtocol } from '../types';

/**
 * A connected async consumer with SDK-backed convenience actions.
 * Returned by MockSDK.getConsumerList()/IAsyncChannel.getConsumerList();
 * reflects the state at the time the list was fetched.
 */
export class MockSDKConsumer implements IConsumer {
  readonly connectionId: string;
  readonly channel: string;
  readonly protocol: TConsumerProtocol;
  readonly streams?: IConsumerStream[];
  readonly path?: string;

  constructor(
    private readonly sdk: MockSDK,
    connectionId: string,
    channel: string,
    protocol: TConsumerProtocol = 'ws',
    streams?: IConsumerStream[],
    path?: string
  ) {
    this.connectionId = connectionId;
    this.channel = channel;
    this.protocol = protocol;
    this.streams = streams;
    this.path = path;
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
