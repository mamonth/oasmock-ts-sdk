/*
Scenario: Building dynamic async reply examples
Given a MockSDK stub and a channel
When reply builders are chained with conditions, delay, drop, and options
Then addAsyncExample is called with mapped AsyncAPI reply parameters
*/

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OASMockValidationError } from '../errors';
import type { IAsyncExampleRegistrar } from '../internal/ports';
import { MockSDK } from '../mock-sdk';
import type { TAsyncConditions, TDropKind } from '../types';
import { MockSDKAsyncReplyExample } from './mock-sdk-async-reply';

const mockAddAsyncExample = vi.fn<IAsyncExampleRegistrar['addAsyncExample']>();
const mockSdk: IAsyncExampleRegistrar = { addAsyncExample: mockAddAsyncExample };

beforeEach(() => {
  mockAddAsyncExample.mockClear();
  mockAddAsyncExample.mockResolvedValue('reply-1');
});

function replyExample(protocol: 'ws' | 'http' | 'signalr' = 'ws'): MockSDKAsyncReplyExample {
  return new MockSDKAsyncReplyExample(mockSdk, '/schema/user/updates', protocol);
}

describe('MockSDKAsyncReplyExample', () => {
  /*
  Scenario: Registering an unconditional reply
  Given a reply builder with no conditions
  When respondWith is called
  Then addAsyncExample receives no conditions and passes response fields
  */
  it('should register an unconditional reply', async () => {
    const id = await replyExample('http').respondWith({
      code: 201,
      headers: { 'x-reply': '1' },
      body: { ok: true },
    });

    expect(id).toBe('reply-1');
    expect(mockAddAsyncExample).toHaveBeenCalledWith({
      channel: '/schema/user/updates',
      protocol: 'http',
      kind: 'reply',
      conditions: undefined,
      delay: undefined,
      code: 201,
      headers: { 'x-reply': '1' },
      drop: undefined,
      once: undefined,
      ttl: undefined,
      validate: undefined,
      payload: { ok: true },
    });
  });

  /*
  Scenario: Registering a conditioned reply
  Given a reply builder with message and connection conditions
  When respondWithOnce is called
  Then conditions, once, raw delay, drop, and ttl are mapped
  */
  it('should register a conditioned one-shot reply', async () => {
    await replyExample('ws')
      .withConditions({
        '{$message.payload.kind}': 'ping',
        '{$connection.header.x-tenant}': 'acme',
      })
      .withDelay('250ms')
      .withDrop('close')
      .respondWithOnce({ body: { pong: true }, ttl: 10 });

    expect(mockAddAsyncExample).toHaveBeenCalledWith(
      expect.objectContaining({
        conditions: {
          '{$message.payload.kind}': 'ping',
          '{$connection.header.x-tenant}': 'acme',
        },
        delay: '250ms',
        drop: 'close',
        once: true,
        ttl: 10,
        payload: { pong: true },
      })
    );
  });

  /*
  Scenario: Builder delay and drop are sent for replies
  Given a reply builder with withDelay and withDrop
  When respondWith is called
  Then addAsyncExample receives the raw builder delay and drop
  */
  it('should send raw builder delay and drop', async () => {
    await replyExample().withDelay('1s').withDrop('reset').respondWith({ body: {} });

    expect(mockAddAsyncExample).toHaveBeenCalledWith(
      expect.objectContaining({ delay: '1s', drop: 'reset' })
    );
  });

  /*
  Scenario: Deferring invalid reply delay validation to addAsyncExample
  Given a reply builder configured with an invalid delay duration
  When withDelay is called and then respondWith is attempted
  Then withDelay does not throw and the raw delay is forwarded for shared validation
  */
  it('should defer invalid delay validation to addAsyncExample', async () => {
    const example = replyExample();
    expect(() => example.withDelay('soon')).not.toThrow();

    await example.respondWith({ body: {} });

    expect(mockAddAsyncExample).toHaveBeenCalledWith(expect.objectContaining({ delay: 'soon' }));
  });

  /*
  Scenario: Deferring invalid reply drop validation to addAsyncExample
  Given a reply builder configured with an unsupported drop kind
  When withDrop is called and then respondWithOnce is attempted
  Then withDrop does not throw and the raw drop is forwarded for shared validation
  */
  it('should defer invalid drop validation to addAsyncExample', async () => {
    const example = replyExample();
    expect(() => example.withDrop('invalid' as TDropKind)).not.toThrow();

    await example.respondWithOnce({ body: {} });

    expect(mockAddAsyncExample).toHaveBeenCalledWith(expect.objectContaining({ drop: 'invalid' }));
  });

  /*
  Scenario: Reply response data contributes only response fields and options
  Given response data with code, headers, body, once, ttl, and validate
  When respondWith is called
  Then those fields are mapped and builder delay/drop stay undefined
  */
  it('should map response fields without delay or drop', async () => {
    await replyExample().respondWith({
      code: 202,
      headers: { 'x-reply': '1' },
      body: { ok: true },
      once: true,
      ttl: 10,
      validate: true,
    });

    expect(mockAddAsyncExample).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 202,
        headers: { 'x-reply': '1' },
        payload: { ok: true },
        once: true,
        ttl: 10,
        validate: true,
        delay: undefined,
        drop: undefined,
      })
    );
  });

  /*
  Scenario: Forwarding reply conditions for shared validation
  Given reply builders with connection, literal-only, or event conditions
  When respondWith is called
  Then the raw conditions are passed to addAsyncExample
  */
  it.each<[string, 'ws' | 'http', TAsyncConditions]>([
    ['connection on HTTP', 'http', { '{$request.body.id}': '1', '{$connection.id}': 'c1' }],
    ['literal-only', 'ws', { static: 'value' }],
    ['event context', 'ws', { '{$event.name}': 'x' }],
  ])('should forward %s conditions to addAsyncExample', async (_name, protocol, conditions) => {
    await replyExample(protocol).withConditions(conditions).respondWith({ body: {} });

    expect(mockAddAsyncExample).toHaveBeenCalledWith(expect.objectContaining({ conditions }));
  });
});

describe('MockSDKAsyncReplyExample validation', () => {
  /*
  Scenario: Rejecting malformed reply conditions
  Given null, array, or string conditions
  When withConditions is called
  Then it throws OASMockValidationError instead of silently ignoring the input
  */
  it.each<[string, unknown]>([
    ['null', null],
    ['array', []],
    ['string', 'conditions'],
  ])('withConditions should reject %s', (_name, conditions) => {
    const example = replyExample();

    expect(() => example.withConditions(conditions as never)).toThrow(OASMockValidationError);
    expect(() => example.withConditions(conditions as never)).toThrow(
      'Async conditions must be a non-null object'
    );
  });

  /*
  Scenario: Rejecting malformed reply response data
  Given null, array, or primitive response data
  When respondWith or respondWithOnce is called
  Then it rejects with OASMockValidationError without calling addAsyncExample
  */
  it.each<[string, unknown]>([
    ['null', null],
    ['array', []],
    ['string', 'data'],
  ])('respondWith and respondWithOnce should reject %s', async (_name, responseData) => {
    const example = replyExample();

    await expect(example.respondWith(responseData as never)).rejects.toBeInstanceOf(
      OASMockValidationError
    );
    await expect(example.respondWithOnce(responseData as never)).rejects.toBeInstanceOf(
      OASMockValidationError
    );
    expect(mockAddAsyncExample).not.toHaveBeenCalled();
  });

  /*
  Scenario: Rejecting runtime delay or drop in reply response data
  Given response data with a defined delay or drop property
  When respondWith or respondWithOnce is called
  Then it rejects with OASMockValidationError directing to the reply builder
  */
  it.each<[string, Record<string, unknown>, RegExp]>([
    ['delay', { body: {}, delay: '250ms' }, /use withDelay\(\) instead/],
    ['drop', { body: {}, drop: 'reset' }, /use withDrop\(\) instead/],
  ])('respondWith and respondWithOnce should reject runtime %s', async (_name, data, message) => {
    const example = replyExample();

    await expect(example.respondWith(data as never)).rejects.toBeInstanceOf(OASMockValidationError);
    await expect(example.respondWith(data as never)).rejects.toThrow(message);
    await expect(example.respondWithOnce(data as never)).rejects.toBeInstanceOf(
      OASMockValidationError
    );
    await expect(example.respondWithOnce(data as never)).rejects.toThrow(message);
    expect(mockAddAsyncExample).not.toHaveBeenCalled();
  });

  /*
  Scenario: Ignoring undefined reply delay and drop properties
  Given response data with explicitly undefined delay and drop properties
  When respondWith is called
  Then it registers normally without rejecting
  */
  it('should treat undefined delay and drop properties as omitted', async () => {
    const data = { body: { ok: true }, delay: undefined, drop: undefined } as never;

    await expect(replyExample().respondWith(data)).resolves.toBe('reply-1');
    expect(mockAddAsyncExample).toHaveBeenCalledWith(
      expect.objectContaining({ payload: { ok: true }, delay: undefined, drop: undefined })
    );
  });

  /*
  Scenario: Forwarding reply response code and headers to the SDK boundary
  Given response data with an out-of-range code or malformed headers
  When respondWith is called
  Then the raw response fields are forwarded to addAsyncExample for shared validation
  */
  it.each<[string, Record<string, unknown>]>([
    ['code below range', { code: 99, body: {} }],
    ['code above range', { code: 600, body: {} }],
    ['fractional code', { code: 200.5, body: {} }],
    ['non-string header', { code: 200, headers: { x: 1 }, body: {} }],
  ])('should forward %s response fields to addAsyncExample', async (_name, responseData) => {
    const example = replyExample();

    await example.respondWith(responseData as never);

    expect(mockAddAsyncExample).toHaveBeenCalledWith(
      expect.objectContaining({
        code: responseData.code,
        headers: responseData.headers,
      })
    );
  });

  /*
  Scenario: Rejecting invalid reply response fields through the real SDK flow
  Given response data with an out-of-range code or malformed headers
  When respondWith is called on a real reply builder
  Then it rejects with OASMockValidationError before any HTTP request
  */
  it.each<[string, Record<string, unknown>]>([
    ['code below range', { code: 99, body: {} }],
    ['code above range', { code: 600, body: {} }],
    ['fractional code', { code: 200.5, body: {} }],
    ['non-string header', { code: 200, headers: { x: 1 }, body: {} }],
    ['non-boolean once', { code: 200, once: 'yes', body: {} }],
    ['non-boolean validate', { code: 200, validate: 1, body: {} }],
  ])('should reject %s before HTTP', async (_name, responseData) => {
    const fetchMock = vi.fn();
    const sdk = new MockSDK('http://localhost:19191', {
      fetch: fetchMock as unknown as typeof fetch,
      trackExamples: false,
    });
    const example = sdk.asyncChannel('/schema/user/updates').onReply();

    await expect(example.respondWith(responseData as never)).rejects.toBeInstanceOf(
      OASMockValidationError
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  /*
  Scenario: Rejecting invalid builder delay and drop through the real SDK flow
  Given a reply builder with an invalid delay or drop
  When respondWith or respondWithOnce is called on a real builder
  Then it rejects with OASMockValidationError before any HTTP request
  */
  it.each<[string, (example: ReturnType<typeof replyExample>) => Promise<string>, RegExp]>([
    [
      'invalid delay',
      (example) => example.withDelay('soon').respondWith({ body: {} }),
      /Invalid duration: soon/,
    ],
    [
      'invalid drop',
      (example) => example.withDrop('invalid' as TDropKind).respondWithOnce({ body: {} }),
      /Invalid drop kind/,
    ],
  ])('should reject %s before HTTP', async (_name, call, message) => {
    const fetchMock = vi.fn();
    const sdk = new MockSDK('http://localhost:19191', {
      fetch: fetchMock as unknown as typeof fetch,
      trackExamples: false,
    });
    const example = new MockSDKAsyncReplyExample(sdk, '/schema/user/updates', 'ws');

    await expect(call(example)).rejects.toBeInstanceOf(OASMockValidationError);
    await expect(call(example)).rejects.toThrow(message);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('MockSDKAsyncReplyExample direct construction validation', () => {
  /*
  Scenario: Rejecting invalid SDK registrars, channels, and protocols at construction
  Given a registrar missing addAsyncExample, an empty channel, or an invalid protocol
  When MockSDKAsyncReplyExample is constructed directly
  Then it throws OASMockValidationError
  */
  it.each<[string, IAsyncExampleRegistrar, string, 'ws' | 'http' | 'signalr']>([
    ['null registrar', null as unknown as IAsyncExampleRegistrar, '/schema/user/updates', 'ws'],
    ['empty registrar', {} as IAsyncExampleRegistrar, '/schema/user/updates', 'ws'],
    [
      'non-callable addAsyncExample',
      { addAsyncExample: 'no' } as unknown as IAsyncExampleRegistrar,
      '/schema/user/updates',
      'ws',
    ],
    ['empty channel', mockSdk, '', 'ws'],
    ['whitespace channel', mockSdk, '   ', 'ws'],
    ['unsupported protocol', mockSdk, '/schema/user/updates', 'ftp' as 'ws'],
  ])('should reject %s', (_name, sdk, channel, protocol) => {
    expect(() => new MockSDKAsyncReplyExample(sdk, channel, protocol)).toThrow(
      OASMockValidationError
    );
  });
});

describe('MockSDKAsyncReplyExample unknown response data keys', () => {
  /*
  Scenario: Rejecting unknown reply response data keys
  Given response data with an unknown key, optionally mapped to undefined
  When respondWith and respondWithOnce are called
  Then both reject with OASMockValidationError before addAsyncExample
  */
  it.each<[string, Record<string, unknown>]>([
    ['unknown key', { body: {}, typo: true }],
    ['unknown key with undefined value', { body: {}, typo: undefined }],
  ])('should reject %s', async (_name, data) => {
    const example = replyExample();
    const message = /Unknown reply response data key: "typo"\. Allowed keys: .*delay, drop/;

    await expect(example.respondWith(data as never)).rejects.toBeInstanceOf(OASMockValidationError);
    await expect(example.respondWith(data as never)).rejects.toThrow(message);
    await expect(example.respondWithOnce(data as never)).rejects.toBeInstanceOf(
      OASMockValidationError
    );
    await expect(example.respondWithOnce(data as never)).rejects.toThrow(message);
    expect(mockAddAsyncExample).not.toHaveBeenCalled();
  });

  /*
  Scenario: Preserving delay and drop guidance for reply response data
  Given reply response data with a defined delay or drop property
  When respondWith is called
  Then the dedicated guidance message is still thrown
  */
  it.each<[string, Record<string, unknown>, RegExp]>([
    ['delay', { body: {}, delay: '1s' }, /use withDelay\(\) instead/],
    ['drop', { body: {}, drop: 'reset' }, /use withDrop\(\) instead/],
  ])('should keep the dedicated %s guidance message', async (_name, data, message) => {
    await expect(replyExample().respondWith(data as never)).rejects.toThrow(message);
    expect(mockAddAsyncExample).not.toHaveBeenCalled();
  });
});
