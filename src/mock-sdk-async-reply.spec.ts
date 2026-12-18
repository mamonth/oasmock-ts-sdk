/*
Scenario: Building dynamic async reply examples
Given a MockSDK stub and a channel
When reply builders are chained with conditions, delay, drop, and options
Then addAsyncExample is called with mapped AsyncAPI reply parameters
*/

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockSDK } from './mock-sdk';
import { MockSDKAsyncReplyExample } from './mock-sdk-async-reply';

const mockAddAsyncExample = vi.fn();
const mockSdk = { addAsyncExample: mockAddAsyncExample } as unknown as MockSDK;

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
  Then conditions, once, delay, drop, and ttl are mapped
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
        delay: 250,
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
  Then addAsyncExample receives the builder delay and drop
  */
  it('should send builder delay and drop', async () => {
    await replyExample().withDelay('1s').withDrop('reset').respondWith({ body: {} });

    expect(mockAddAsyncExample).toHaveBeenCalledWith(
      expect.objectContaining({ delay: 1000, drop: 'reset' })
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

  /*
  Scenario: Rejecting connection conditions on HTTP targets
  Given an HTTP reply with a connection condition
  When respondWith is called
  Then throws before calling the server
  */
  it('should reject connection conditions on HTTP replies', async () => {
    const example = replyExample('http').withConditions({
      '{$request.body.id}': '1',
      '{$connection.id}': 'c1',
    });

    await expect(example.respondWith({ body: {} })).rejects.toThrow(
      'Connection conditions ({$connection.*}) are not supported on HTTP targets'
    );
    expect(mockAddAsyncExample).not.toHaveBeenCalled();
  });

  /*
  Scenario: Rejecting literal-only reply conditions
  Given a reply condition without any reply context
  When respondWith is called
  Then throws before calling the server
  */
  it('should reject literal-only reply conditions', async () => {
    const example = replyExample().withConditions({ static: 'value' });

    await expect(example.respondWith({ body: {} })).rejects.toThrow(
      'Reply conditions must reference a reply context'
    );
    expect(mockAddAsyncExample).not.toHaveBeenCalled();
  });

  /*
  Scenario: Rejecting event contexts on reply examples
  Given a reply condition referencing the event context
  When respondWith is called
  Then throws before calling the server
  */
  it('should reject event contexts on reply examples', async () => {
    const example = replyExample().withConditions({ '{$event.name}': 'x' });

    await expect(example.respondWith({ body: {} })).rejects.toThrow(
      'Reply examples cannot use the event context'
    );
    expect(mockAddAsyncExample).not.toHaveBeenCalled();
  });
});
