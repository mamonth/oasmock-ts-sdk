/*
Scenario: Resolving and running bounded example cleanup
Given cleanup options and a set of example IDs
When limits are resolved and deletions are attempted
Then defaults, validation, batching, timeout, and failure reporting are honored
*/

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_TIMER_MS } from '../constants';
import { OASMockApiError, OASMockValidationError } from '../errors';
import type { IClearExamplesOptions } from '../types';
import { cleanupExamples, deletionError, resolveCleanupPlan } from './example-cleanup';

const { mockParseDurationToMs } = vi.hoisted(() => ({
  mockParseDurationToMs: vi.fn(),
}));

vi.mock('./duration', () => ({
  parseDurationToMs: mockParseDurationToMs,
}));

describe('resolveCleanupPlan', () => {
  beforeEach(() => {
    mockParseDurationToMs.mockReset();
    mockParseDurationToMs.mockImplementation((value: number | string) => {
      if (value === 'soon') {
        throw new OASMockValidationError('Invalid duration: soon');
      }
      if (value === '0ms') {
        return 0;
      }
      if (value === '1s') {
        return 1000;
      }
      if (value === `${MAX_TIMER_MS}ms`) {
        return MAX_TIMER_MS;
      }
      if (value === `${MAX_TIMER_MS + 1}ms`) {
        return MAX_TIMER_MS + 1;
      }
      return typeof value === 'number' ? value : Number(value);
    });
  });

  /*
  Scenario: Applying cleanup defaults
  Given no options
  When resolveCleanupPlan runs
  Then the documented defaults are returned without parsing a timeout
  */
  it('should apply defaults', () => {
    expect(resolveCleanupPlan()).toEqual({ batchSize: 8, timeoutMs: 30000 });
    expect(mockParseDurationToMs).not.toHaveBeenCalled();
  });

  /*
  Scenario: Accepting a numeric timeout
  Given a numeric timeout option
  When resolveCleanupPlan runs
  Then the timeout is parsed through the duration helper
  */
  it('should accept a numeric timeout', () => {
    expect(resolveCleanupPlan({ batchSize: 2, timeout: 50 })).toEqual({
      batchSize: 2,
      timeoutMs: 50,
    });
    expect(mockParseDurationToMs).toHaveBeenCalledWith(50);
  });

  /*
  Scenario: Accepting a duration-string timeout
  Given a duration-string timeout option
  When resolveCleanupPlan runs
  Then the helper result is used as the timeout
  */
  it('should accept a duration string', () => {
    expect(resolveCleanupPlan({ timeout: '1s' })).toEqual({
      batchSize: 8,
      timeoutMs: 1000,
    });
    expect(mockParseDurationToMs).toHaveBeenCalledWith('1s');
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
    expect(() => resolveCleanupPlan({ batchSize: 2, concurrency: 2 })).toThrow(
      OASMockValidationError
    );
    expect(() => resolveCleanupPlan({ batchSize: 2, concurrency: 2 })).toThrow(
      'batchSize and deprecated concurrency are aliases'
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
      batchSize: 8,
      timeoutMs: MAX_TIMER_MS,
    });
  });

  /*
  Scenario: Rejecting invalid cleanup options
  Given non-positive, fractional, over-maximum, or malformed values
  When resolveCleanupPlan runs
  Then it throws a descriptive error
  */
  it.each<[string, IClearExamplesOptions, string]>([
    ['zero batchSize', { batchSize: 0 }, 'batchSize must be a positive integer'],
    ['fractional batchSize', { batchSize: 1.5 }, 'batchSize must be a positive integer'],
    ['zero deprecated concurrency', { concurrency: 0 }, 'batchSize must be a positive integer'],
    ['zero timeout', { timeout: 0 }, 'timeout must be a positive integer'],
    ['zero duration', { timeout: '0ms' }, 'timeout must be a positive integer'],
    ['malformed duration', { timeout: 'soon' }, 'Invalid duration: soon'],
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
    expect(() => resolveCleanupPlan(options)).toThrow(OASMockValidationError);
    expect(() => resolveCleanupPlan(options)).toThrow(message);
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
    expect(() => resolveCleanupPlan(options as unknown as IClearExamplesOptions)).toThrow(
      OASMockValidationError
    );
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
    expect(() => resolveCleanupPlan(options as unknown as IClearExamplesOptions)).toThrow(
      OASMockValidationError
    );
    expect(() => resolveCleanupPlan(options as unknown as IClearExamplesOptions)).toThrow(
      /Unknown cleanup option key: "typo"\. Allowed keys: batchSize, concurrency, timeout/
    );
  });
});

describe('deletionError', () => {
  /*
  Scenario: Building an API deletion error with context
  Given an example ID, detail, cause, status, and details payload
  When deletionError runs
  Then returns an OASMockApiError preserving the message, cause, status, and details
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
    expect(error).toMatchObject({
      message: 'Failed to delete example: ex-1 (status 500)',
      status: 500,
      details,
      cause,
      exampleId: 'ex-1',
    });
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
    expect(deleteExample).toHaveBeenCalledTimes(2);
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
    const resolvers: Array<() => void> = [];
    const deleteExample = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolvers.push(resolve);
        })
    );

    const cleanup = cleanupExamples(['a', 'b', 'c'], deleteExample, {
      batchSize: 2,
      timeoutMs: 1000,
    });
    expect(deleteExample).toHaveBeenCalledTimes(2);

    resolvers[0]?.();
    resolvers[1]?.();
    await vi.waitFor(() => expect(deleteExample).toHaveBeenCalledTimes(3));

    resolvers[2]?.();
    const outcome = await cleanup;

    expect(outcome.deleted).toEqual(['a', 'b', 'c']);
    expect(outcome.failures).toEqual([]);
  });
});
