/*
Scenario: Building dynamic async reply examples
Given a MockSDK stub and a channel
When reply builders are chained with conditions, delay, drop, and options
Then addAsyncExample is called with mapped AsyncAPI reply parameters
*/

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OASMockValidationError } from '../errors';
import type { IAsyncExampleRegistrar } from '../index';
import { MockSDK } from '../mock-sdk';
import { captureError, captureRejection } from '../test-support/errors';
import type { IAsyncReplyExample, TAsyncConditions, TAsyncProtocol } from '../types';
import { MockSDKAsyncReplyExample } from './mock-sdk-async-reply';

const CHANNEL = '/schema/user/updates';
const BASE_URL = 'http://localhost:19191';

const mockAddAsyncExample = vi.fn<IAsyncExampleRegistrar['addAsyncExample']>();
const mockSdk: IAsyncExampleRegistrar = { addAsyncExample: mockAddAsyncExample };

beforeEach(() => {
  mockAddAsyncExample.mockReset();
  mockAddAsyncExample.mockResolvedValue('reply-1');
});

function replyExample(protocol: TAsyncProtocol = 'ws'): MockSDKAsyncReplyExample {
  return new MockSDKAsyncReplyExample(mockSdk, CHANNEL, protocol);
}

function respondWithInvalid(example: IAsyncReplyExample, data: unknown): Promise<string> {
  // @ts-expect-error intentionally malformed runtime response data
  return example.respondWith(data);
}

function respondWithOnceInvalid(example: IAsyncReplyExample, data: unknown): Promise<string> {
  // @ts-expect-error intentionally malformed runtime response data
  return example.respondWithOnce(data);
}

function constructReplyExample(
  sdk: unknown,
  channel: unknown,
  protocol: unknown
): MockSDKAsyncReplyExample {
  // @ts-expect-error intentionally invalid runtime constructor inputs
  return new MockSDKAsyncReplyExample(sdk, channel, protocol);
}

function createRealReplyExample(protocol: TAsyncProtocol = 'ws'): {
  example: IAsyncReplyExample;
  fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
} {
  const fetchMock = vi.fn<typeof fetch>();
  const sdk = new MockSDK(BASE_URL, { fetch: fetchMock, trackExamples: false });
  const example = sdk.asyncChannel(CHANNEL, protocol).onReply();
  return { example, fetchMock };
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
      channel: CHANNEL,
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
    const error = captureError<Error>(() => {
      // @ts-expect-error intentionally malformed runtime conditions
      return replyExample().withConditions(conditions);
    });

    expect(error).toBeInstanceOf(OASMockValidationError);
    expect(error.message).toContain('Async conditions must be a non-null object');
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

    const respondError = await captureRejection<Error>(() =>
      respondWithInvalid(example, responseData)
    );
    expect(respondError).toBeInstanceOf(OASMockValidationError);
    expect(respondError.message).toContain('Response data must be a non-null object');

    const onceError = await captureRejection<Error>(() =>
      respondWithOnceInvalid(example, responseData)
    );
    expect(onceError).toBeInstanceOf(OASMockValidationError);
    expect(onceError.message).toContain('Response data must be a non-null object');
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

    const respondError = await captureRejection<Error>(() => respondWithInvalid(example, data));
    expect(respondError).toBeInstanceOf(OASMockValidationError);
    expect(respondError.message).toMatch(message);

    const onceError = await captureRejection<Error>(() => respondWithOnceInvalid(example, data));
    expect(onceError).toBeInstanceOf(OASMockValidationError);
    expect(onceError.message).toMatch(message);
    expect(mockAddAsyncExample).not.toHaveBeenCalled();
  });

  /*
  Scenario: Ignoring undefined reply delay and drop properties
  Given response data with explicitly undefined delay and drop properties
  When respondWith is called
  Then it registers normally without rejecting
  */
  it('should treat undefined delay and drop properties as omitted', async () => {
    const data = { body: { ok: true }, delay: undefined, drop: undefined };

    await expect(replyExample().respondWith(data)).resolves.toBe('reply-1');
    expect(mockAddAsyncExample).toHaveBeenCalledWith(
      expect.objectContaining({ payload: { ok: true }, delay: undefined, drop: undefined })
    );
  });

  /*
  Scenario: Rejecting invalid reply response fields through the real SDK flow
  Given response data with an out-of-range code, malformed headers, or invalid flags
  When respondWith is called on a real reply builder
  Then it rejects with OASMockValidationError before any HTTP request
  */
  it.each<[string, Record<string, unknown>, RegExp]>([
    ['code below range', { code: 99, body: {} }, /Invalid response code: 99/],
    ['code above range', { code: 600, body: {} }, /Invalid response code: 600/],
    ['fractional code', { code: 200.5, body: {} }, /Invalid response code: 200\.5/],
    [
      'non-string header',
      { code: 200, headers: { x: 1 }, body: {} },
      /Invalid header value for "x"/,
    ],
    ['non-boolean once', { code: 200, once: 'yes', body: {} }, /once must be a boolean/],
    ['non-boolean validate', { code: 200, validate: 1, body: {} }, /validate must be a boolean/],
  ])('should reject %s before HTTP', async (_name, responseData, message) => {
    const { example, fetchMock } = createRealReplyExample();

    const error = await captureRejection<Error>(() => respondWithInvalid(example, responseData));
    expect(error).toBeInstanceOf(OASMockValidationError);
    expect(error.message).toMatch(message);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  /*
  Scenario: Rejecting invalid builder delay and drop through the real SDK flow
  Given a reply builder with an invalid delay or drop
  When respondWith or respondWithOnce is called on a real builder
  Then it rejects with OASMockValidationError before any HTTP request
  */
  it.each<[string, (example: IAsyncReplyExample) => Promise<string>, RegExp]>([
    [
      'invalid delay',
      (example) => example.withDelay('soon').respondWith({ body: {} }),
      /Invalid duration: soon/,
    ],
    [
      'invalid drop',
      (example) => {
        // @ts-expect-error intentionally invalid runtime drop kind
        return example.withDrop('invalid').respondWithOnce({ body: {} });
      },
      /Invalid drop kind/,
    ],
  ])('should reject %s before HTTP', async (_name, call, message) => {
    const { example, fetchMock } = createRealReplyExample();

    const error = await captureRejection<Error>(() => call(example));
    expect(error).toBeInstanceOf(OASMockValidationError);
    expect(error.message).toMatch(message);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  /*
  Scenario: Rejecting invalid reply conditions through the real SDK flow
  Given reply builders with connection-on-HTTP, literal-only, or event conditions
  When respondWith is called on a real builder
  Then it rejects with OASMockValidationError before any HTTP request
  */
  it.each<[string, TAsyncProtocol, TAsyncConditions, RegExp]>([
    [
      'connection on HTTP',
      'http',
      { '{$request.body.id}': '1', '{$connection.id}': 'c1' },
      /Connection conditions .* are not supported on HTTP targets/,
    ],
    ['literal-only', 'ws', { static: 'value' }, /Reply conditions must reference a reply context/],
    [
      'event context',
      'ws',
      { '{$event.name}': 'x' },
      /Reply examples cannot use the event context/,
    ],
  ])('should reject %s conditions before HTTP', async (_name, protocol, conditions, message) => {
    const { example, fetchMock } = createRealReplyExample(protocol);
    const configured = example.withConditions(conditions);

    const error = await captureRejection<Error>(() => configured.respondWith({ body: {} }));
    expect(error).toBeInstanceOf(OASMockValidationError);
    expect(error.message).toMatch(message);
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
  it.each<[string, unknown, string, unknown]>([
    ['null registrar', null, CHANNEL, 'ws'],
    ['empty registrar', {}, CHANNEL, 'ws'],
    ['non-callable addAsyncExample', { addAsyncExample: 'no' }, CHANNEL, 'ws'],
    ['empty channel', mockSdk, '', 'ws'],
    ['whitespace channel', mockSdk, '   ', 'ws'],
    ['unsupported protocol', mockSdk, CHANNEL, 'ftp'],
  ])('should reject %s', (_name, sdk, channel, protocol) => {
    const error = captureError(() => constructReplyExample(sdk, channel, protocol));

    expect(error).toBeInstanceOf(OASMockValidationError);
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

    const respondError = await captureRejection<Error>(() => respondWithInvalid(example, data));
    expect(respondError).toBeInstanceOf(OASMockValidationError);
    expect(respondError.message).toMatch(message);

    const onceError = await captureRejection<Error>(() => respondWithOnceInvalid(example, data));
    expect(onceError).toBeInstanceOf(OASMockValidationError);
    expect(onceError.message).toMatch(message);
    expect(mockAddAsyncExample).not.toHaveBeenCalled();
  });
});
