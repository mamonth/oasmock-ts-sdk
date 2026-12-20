/*
Scenario: Wrapping generated-client failures from real HTTP responses
Given a custom fetch implementation returning raw HTTP responses
When an HTTP client method is called
Then response parsing and error normalization follow the HTTP contract
*/

import { describe, expect, it } from 'vitest';
import { OASMockApiError } from '../errors';
import { captureRejection } from '../test-support/errors';
import { createHttpClient } from './http';

describe('createHttpClient custom fetch error handling', () => {
  /*
  Scenario: Rejecting an HTTP 200 response with invalid JSON
  Given a custom fetch returns 200 application/json with a malformed body
  When createExample is called
  Then it rejects with OASMockApiError carrying the SyntaxError as cause
  */
  it('should normalize invalid JSON 200 responses into OASMockApiError', async () => {
    const customFetch = (async () =>
      new Response('not json', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })) as unknown as typeof fetch;
    const client = createHttpClient('http://localhost:19191', { fetch: customFetch });

    const error = await captureRejection(() =>
      client.createExample({ path: '/test', response: { code: 200 } })
    );

    expect(error).toBeInstanceOf(OASMockApiError);
    expect((error as OASMockApiError).cause).toBeInstanceOf(SyntaxError);
    expect((error as OASMockApiError).details).toBe((error as OASMockApiError).cause);
  });

  /*
  Scenario: Returning parsed data from a valid 200 JSON response
  Given a custom fetch returns 200 application/json with a valid example response
  When createExample is called
  Then the parsed response data is returned
  */
  it('should return parsed JSON from a valid response', async () => {
    const payload = { success: true, id: 'example-1' };
    const customFetch = (async () =>
      new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })) as unknown as typeof fetch;
    const client = createHttpClient('http://localhost:19191', { fetch: customFetch });

    const result = await client.createExample({ path: '/test', response: { code: 200 } });

    expect(result).toEqual(payload);
  });

  /*
  Scenario: Mapping a plain-text HTTP error response
  Given a custom fetch returns 400 text/plain with a non-JSON error body
  When createExample is called
  Then it rejects with OASMockApiError carrying the text message and status
  */
  it('should map plain-text HTTP errors into OASMockApiError', async () => {
    const customFetch = (async () =>
      new Response('bad request', {
        status: 400,
        headers: { 'content-type': 'text/plain' },
      })) as unknown as typeof fetch;
    const client = createHttpClient('http://localhost:19191', { fetch: customFetch });

    const error = await captureRejection(() =>
      client.createExample({ path: '/test', response: { code: 200 } })
    );

    expect(error).toBeInstanceOf(OASMockApiError);
    expect(error).toMatchObject({
      message: 'bad request',
      status: 400,
      details: 'bad request',
    });
  });
});
