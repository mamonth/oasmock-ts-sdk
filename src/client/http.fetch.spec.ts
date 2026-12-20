/*
Scenario: Wrapping generated-client failures from real HTTP responses
Given a custom fetch implementation returning a 200 response with invalid JSON
When an HTTP client method is called
Then the generated JSON parse failure is normalized into OASMockApiError
*/

import { describe, expect, it, vi } from 'vitest';
import { OASMockApiError } from '../errors';
import { createHttpClient } from './http';

describe('createHttpClient custom fetch error handling', () => {
  /*
  Scenario: Rejecting an HTTP 200 response with invalid JSON
  Given a custom fetch returns 200 application/json with a malformed body
  When createExample is called
  Then it rejects with OASMockApiError carrying the SyntaxError as cause
  */
  it('should normalize invalid JSON 200 responses into OASMockApiError', async () => {
    const customFetch = vi.fn(
      async () =>
        new Response('not json', {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
    ) as unknown as typeof fetch;
    const client = createHttpClient('http://localhost:19191', { fetch: customFetch });

    const error = await client
      .createExample({ path: '/test', response: { code: 200 } })
      .catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(OASMockApiError);
    expect((error as OASMockApiError).cause).toBeInstanceOf(SyntaxError);
    expect(error).toMatchObject({ details: expect.any(SyntaxError) });
  });

  /*
  Scenario: Returning parsed data from a valid 200 JSON response
  Given a custom fetch returns 200 application/json with a valid example response
  When createExample is called
  Then the parsed response data is returned
  */
  it('should return parsed JSON from a valid response', async () => {
    const payload = { success: true, id: 'example-1' };
    const customFetch = vi.fn(
      async () =>
        new Response(JSON.stringify(payload), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
    ) as unknown as typeof fetch;
    const client = createHttpClient('http://localhost:19191', { fetch: customFetch });

    const result = await client.createExample({ path: '/test', response: { code: 200 } });

    expect(result).toEqual(payload);
  });
});
