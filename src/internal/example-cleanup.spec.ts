/*
Scenario: Resolving and running bounded example cleanup
Given cleanup options and a set of example IDs
When limits are resolved and deletions are attempted
Then defaults, validation, batching, timeout, and failure reporting are honored
*/

import { describe, expect, it, vi } from 'vitest';
import { EXAMPLE_CLEANUP_DEFAULTS, MAX_TIMER_MS } from '../constants';
import { OASMockApiError, OASMockValidationError } from '../errors';
import { captureError } from '../test-support/errors';
import type { IClearExamplesOptions } from '../types';
import { cleanupExamples, deletionError, resolveCleanupPlan } from './example-cleanup';

describe('resolveCleanupPlan', () => {
  /*
  Scenario: Applying cleanup defaults
  Given no options
  When resolveCleanupPlan runs
  Then the documented defaults are returned
  */
  it('should apply defaults', () => {
    expect(resolveCleanupPlan()).toEqual({
      batchSize: EXAMPLE_CLEANUP_DEFAULTS.BATCH_SIZE,
      timeoutMs: EXAMPLE_CLEANUP_DEFAULTS.TIMEOUT_MS,
    });
  });

  /*
  Scenario: Accepting a numeric timeout
  Given a numeric timeout option
  When resolveCleanupPlan runs
  Then the timeout is resolved in milliseconds
  */
  it('should accept a numeric timeout', () => {
    expect(resolveCleanupPlan({ batchSize: 2, timeout: 50 })).toEqual({
      batchSize: 2,
      timeoutMs: 50,
    });
  });

  /*
  Scenario: Accepting a duration-string timeout
  Given a duration-string timeout option
  When resolveCleanupPlan runs
  Then the duration is parsed into milliseconds
  */
  it('should accept a duration string', () => {
    expect(resolveCleanupPlan({ timeout: '1s' })).toEqual({
      batchSize: EXAMPLE_CLEANUP_DEFAULTS.BATCH_SIZE,
      timeoutMs: 1000,
    });
  });

  /*
  Scenario: Accepting the deprecated concurrency alias
  Given only the deprecated concurrency option
  When resolveCleanupPlan runs
  Then concurrency is used as the batch size
  */
  it('should accept the deprecated concurrency alias', () => {
    expect(resolveCleanupPlan({ concurrency: 2, timeout: 50 })).toEqual({
      batchSize: 2,
      timeoutMs: 50,
    });
  });

  /*
  Scenario: Rejecting ambiguous batch size aliases
  Given both batchSize and the deprecated concurrency option
  When resolveCleanupPlan runs
  Then it rejects with OASMockValidationError explaining they are aliases
  */
  it('should reject when both batchSize and concurrency are supplied', () => {
    const failure = captureError(() => resolveCleanupPlan({ batchSize: 2, concurrency: 2 }));

    expect(failure).toBeInstanceOf(OASMockValidationError);
    expect((failure as Error).message).toBe(
      'batchSize and deprecated concurrency are aliases; specify only batchSize'
    );
  });

  /*
  Scenario: Accepting the maximum setTimeout-safe timeout
  Given numeric and duration-string timeouts equal to MAX_TIMER_MS
  When resolveCleanupPlan runs
  Then the timeout is accepted unchanged
  */
  it.each([
    MAX_TIMER_MS,
    `${MAX_TIMER_MS}ms`,
  ] as const)('should accept the maximum timeout %s', (timeout) => {
    expect(resolveCleanupPlan({ timeout })).toEqual({
      batchSize: EXAMPLE_CLEANUP_DEFAULTS.BATCH_SIZE,
      timeoutMs: MAX_TIMER_MS,
    });
  });

  /*
  Scenario: Rejecting invalid cleanup options
  Given non-positive, fractional, over-maximum, or malformed values
  When resolveCleanupPlan runs
  Then it throws a descriptive OASMockValidationError
  */
  it.each<[string, IClearExamplesOptions, string]>([
    ['zero batchSize', { batchSize: 0 }, 'batchSize must be a positive integer'],
    ['fractional batchSize', { batchSize: 1.5 }, 'batchSize must be a positive integer'],
    ['zero deprecated concurrency', { concurrency: 0 }, 'batchSize must be a positive integer'],
    ['zero timeout', { timeout: 0 }, 'timeout must be a positive integer number of milliseconds'],
    [
      'zero duration',
      { timeout: '0ms' },
      'timeout must be a positive integer number of milliseconds',
    ],
    [
      'malformed duration',
      { timeout: 'soon' },
      "Invalid duration: soon. Expected format like '500ms', '1s', '2m', '1h'",
    ],
    [
      'numeric timeout over max',
      { timeout: MAX_TIMER_MS + 1 },
      `timeout must not exceed ${MAX_TIMER_MS} ms`,
    ],
    [
      'string timeout over max',
      { timeout: `${MAX_TIMER_MS + 1}ms` },
      `timeout must not exceed ${MAX_TIMER_MS} ms`,
    ],
  ])('should reject %s', (_name, options, message) => {
    const failure = captureError(() => resolveCleanupPlan(options));

    expect(failure).toBeInstanceOf(OASMockValidationError);
    expect((failure as Error).message).toBe(message);
  });

  /*
  Scenario: Rejecting non-object cleanup options
  Given null, array, primitive string, and number options
  When resolveCleanupPlan runs
  Then it throws OASMockValidationError instead of a raw TypeError
  */
  it.each([
    ['null', null],
    ['array', []],
    ['string', 'options'],
    ['number', 1],
  ])('should reject %s cleanup options', (_name, options) => {
    const failure = captureError(() =>
      resolveCleanupPlan(options as unknown as IClearExamplesOptions)
    );

    expect(failure).toBeInstanceOf(OASMockValidationError);
    expect((failure as Error).message).toBe('Cleanup options must be an object');
  });

  /*
  Scenario: Rejecting unknown cleanup option keys
  Given cleanup options with an unknown key, optionally mapped to undefined
  When resolveCleanupPlan runs
  Then it rejects with OASMockValidationError naming the key and allowed keys
  */
  it.each<[string, Record<string, unknown>]>([
    ['unknown key', { batchSize: 2, typo: true }],
    ['unknown key with undefined value', { timeout: 50, typo: undefined }],
  ])('should reject %s', (_name, options) => {
    const failure = captureError(() =>
      resolveCleanupPlan(options as unknown as IClearExamplesOptions)
    );

    expect(failure).toBeInstanceOf(OASMockValidationError);
    expect((failure as Error).message).toBe(
      'Unknown cleanup option key: "typo". Allowed keys: batchSize, concurrency, timeout'
    );
  });
});

describe('deletionError', () => {
  /*
  Scenario: Building an API deletion error with context
  Given an example ID, detail, cause, status, and details payload
  When deletionError runs
  Then it returns an OASMockApiError preserving the message, cause, status, and details
  */
  it('should build an OASMockApiError carrying status, details, and cause', () => {
    const cause = new Error('server failed');
    const details = { error: 'server failed' };
    const error = deletionError({
      exampleId: 'ex-1',
      detail: ' (status 500)',
      cause,
      status: 500,
      details,
    });

    expect(error).toBeInstanceOf(OASMockApiError);
    expect(error.message).toBe('Failed to delete example: ex-1 (status 500)');
    expect(error.status).toBe(500);
    expect(error.details).toBe(details);
    expect(error.cause).toBe(cause);
    expect(error.exampleId).toBe('ex-1');
  });
});

describe('cleanupExamples', () => {
  /*
  Scenario: Reporting every attempt without rejecting
  Given one deletable and one failing ID
  When cleanupExamples runs
  Then every attempt is made and the failure is returned with its ID
  */
  it('should report failures after all attempts', async () => {
    const deleteExample = vi.fn(async (id: string) => {
      if (id === 'bad') {
        throw new Error('boom');
      }
    });

    const outcome = await cleanupExamples(['ok', 'bad'], deleteExample, {
      batchSize: 2,
      timeoutMs: 1000,
    });

    expect(outcome.deleted).toEqual(['ok']);
    expect(outcome.failures).toEqual([{ id: 'bad', error: expect.any(Error) }]);
    expect(outcome.failures[0]?.error.message).toBe('boom');
  });

  /*
  Scenario: Enforcing a hard timeout when the transport ignores aborts
  Given a delete that never resolves and ignores the signal
  When cleanupExamples runs with a short timeout
  Then the attempt fails instead of hanging
  */
  it('should time out even when the transport ignores the signal', async () => {
    const deleteExample = vi.fn(() => new Promise<void>(() => {}));

    const outcome = await cleanupExamples(['hung'], deleteExample, {
      batchSize: 1,
      timeoutMs: 10,
    });

    expect(outcome.deleted).toEqual([]);
    expect(outcome.failures[0]?.id).toBe('hung');
    expect(outcome.failures[0]?.error).toBeInstanceOf(OASMockApiError);
    expect(outcome.failures[0]?.error).toMatchObject({ exampleId: 'hung' });
    expect(outcome.failures[0]?.error.message).toBe(
      'Failed to delete example: hung (timed out after 10ms)'
    );
  });

  /*
  Scenario: Keeping each batch within the configured batch size
  Given three IDs and a batch size of two
  When cleanupExamples runs
  Then at most two deletes are in flight before the next batch
  */
  it('should respect the batch size limit', async () => {
    const started: string[] = [];
    const resolvers: Array<() => void> = [];
    let inFlight = 0;
    let maxInFlight = 0;
    const deleteExample = async (id: string) => {
      started.push(id);
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise<void>((resolve) => {
        resolvers.push(resolve);
      });
      inFlight -= 1;
    };

    const cleanup = cleanupExamples(['a', 'b', 'c'], deleteExample, {
      batchSize: 2,
      timeoutMs: 1000,
    });

    await vi.waitFor(() => expect(started).toEqual(['a', 'b']));
    expect(resolvers).toHaveLength(2);

    resolvers[0]?.();
    resolvers[1]?.();
    await vi.waitFor(() => expect(started).toEqual(['a', 'b', 'c']));

    expect(maxInFlight).toBe(2);
    resolvers[2]?.();
    const outcome = await cleanup;

    expect(outcome).toEqual({ deleted: ['a', 'b', 'c'], failures: [] });
  });
});
