/*
Scenario: Running operations with a hard timeout
Given resolving, rejecting, and hanging operations
When withTimeout runs
Then results, errors, timeout errors, and abort signals follow the contract
*/

import { describe, expect, it, vi } from 'vitest';
import { withTimeout } from './timeout';

describe('withTimeout', () => {
  /*
  Scenario: Returning an operation result before the timeout
  Given an operation that resolves promptly
  When withTimeout runs
  Then the resolved value is returned
  */
  it('should return the operation result', async () => {
    await expect(
      withTimeout(
        async () => 'ok',
        1000,
        () => new Error('timed out')
      )
    ).resolves.toBe('ok');
  });

  /*
  Scenario: Propagating an operation rejection before the timeout
  Given an operation that rejects
  When withTimeout runs
  Then the original error is thrown
  */
  it('should propagate an operation rejection', async () => {
    const failure = new Error('operation failed');

    await expect(
      withTimeout(
        async () => {
          throw failure;
        },
        1000,
        () => new Error('timed out')
      )
    ).rejects.toBe(failure);
  });

  /*
  Scenario: Timing out an operation that ignores aborts
  Given an operation that never resolves and a short timeout
  When withTimeout runs
  Then it rejects with the timeout error and aborts the signal
  */
  it('should reject and abort when the operation hangs', async () => {
    const abortListener = vi.fn();
    const createTimeoutError = vi.fn(() => new Error('timed out after 10ms'));

    const failure = await withTimeout(
      (signal) => {
        signal.addEventListener('abort', abortListener);
        return new Promise<never>(() => {});
      },
      10,
      createTimeoutError
    ).catch((error: unknown) => error);

    expect(failure).toEqual(new Error('timed out after 10ms'));
    expect(createTimeoutError).toHaveBeenCalledTimes(1);
    expect(abortListener).toHaveBeenCalledTimes(1);
  });

  /*
  Scenario: Passing a usable operation signal
  Given an operation that inspects its abort signal before resolving
  When withTimeout runs
  Then the signal starts unaborted and resolves normally
  */
  it('should pass a non-aborted signal to the operation', async () => {
    const signal = await withTimeout(
      async (operationSignal) => operationSignal,
      1000,
      () => new Error('timed out')
    );

    expect(signal).toBeInstanceOf(AbortSignal);
    expect(signal.aborted).toBe(false);
  });
});
