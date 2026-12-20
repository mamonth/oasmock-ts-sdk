import type {
  IAsyncExampleRequest,
  IConsumer,
  IDisconnectOptions,
  IFireEventOptions,
  IPushMessageOptions,
  IRequestConditions,
  IResponseData,
} from '../types';

export interface IConsumerActions {
  disconnectConsumer(connectionId: string, options?: IDisconnectOptions): Promise<void>;
  pushToChannel(channel: string, options?: IPushMessageOptions): Promise<void>;
}

export interface IAsyncExampleRegistrar {
  addAsyncExample(params: IAsyncExampleRequest): Promise<string>;
}

export interface IAsyncChannelActions extends IAsyncExampleRegistrar {
  pushToChannel(channel: string, options?: IPushMessageOptions): Promise<void>;
  fireEvent(name: string, options?: IFireEventOptions): Promise<void>;
  getConsumerList(channel?: string): Promise<IConsumer[]>;
}

export interface IExampleRegistrar {
  setExample(conditions: IRequestConditions, responseData: IResponseData): Promise<string>;
}
