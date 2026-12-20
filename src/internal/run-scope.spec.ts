/*
Scenario: Running scenarios with guaranteed cleanup outcome handling
Given scenario callbacks, cleanup targets, and captured outcomes
When runScenarioAndCleanup and unwrapOutcome run
Then cleanup is attempted in order and error precedence matches runInScope
*/

import { describe, expect, it, vi } from 'vitest';
import { captureError } from '../test-support/errors';
import {
  type IScenarioRunOutcome,
  type IScenarioScope,
  runScenarioAndCleanup,
  unwrapOutcome,
} from './run-scope';

function scopeStub(): IScenarioScope {
  return {
    clearExamples: vi.fn<() => Promise<void>>(async () => undefined),
    close: vi.fn<() => void>(),
  };
}

describe('runScenarioAndCleanup', () => {
  /*
  Scenario: Capturing a fulfilled scenario and successful cleanup
  Given a synchronous scenario result and a clean scope
  When runScenarioAndCleanup runs
  Then it returns a fulfilled outcome and clears examples before closing
  */
  it('should capture a result and run cleanup in order', async () => {
    const calls: string[] = [];
    const scope = {
      clearExamples: vi.fn(async () => {
        calls.push('clear');
      }),
      close: vi.fn(() => {
        calls.push('close');
      }),
    };

    const outcome = await runScenarioAndCleanup(() => {
      calls.push('scenario');
      return 42;
    }, scope);

    expect(outcome).toEqual({
      scenario: { status: 'fulfilled', value: 42 },
      cleanupErrors: [],
    });
    expect(calls).toEqual(['scenario', 'clear', 'close']);
  });

  /*
  Scenario: Distinguishing thrown undefined from a fulfilled undefined result
  Given scenarios that throw undefined and return undefined
  When runScenarioAndCleanup runs
  Then outcomes record the correct status
  */
  it('should distinguish a thrown undefined from a fulfilled undefined', async () => {
    const thrown = await runScenarioAndCleanup(() => {
      throw undefined;
    }, scopeStub());
    const returned = await runScenarioAndCleanup(() => undefined, scopeStub());

    expect(thrown.scenario).toEqual({ status: 'rejected', error: undefined });
    expect(returned.scenario).toEqual({ status: 'fulfilled', value: undefined });
  });

  /*
  Scenario: Capturing scenario and cleanup errors without short-circuiting
  Given a rejected scenario and cleanup that throws from clear and close
  When runScenarioAndCleanup runs
  Then every error is captured in order
  */
  it('should capture scenario, clear, and close errors in order', async () => {
    const scenarioError = new Error('scenario');
    const clearError = new Error('clear');
    const closeError = new Error('close');
    const scope = {
      clearExamples: vi.fn(async () => {
        throw clearError;
      }),
      close: vi.fn(() => {
        throw closeError;
      }),
    };

    const outcome = await runScenarioAndCleanup(async () => {
      throw scenarioError;
    }, scope);

    expect(outcome).toEqual({
      scenario: { status: 'rejected', error: scenarioError },
      cleanupErrors: [clearError, closeError],
    });
  });
});

describe('unwrapOutcome', () => {
  const scenarioError = new Error('scenario');
  const firstCleanupError = new Error('cleanup-1');
  const secondCleanupError = new Error('cleanup-2');

  /*
  Scenario: Returning a fulfilled result without cleanup errors
  Given a fulfilled outcome with no cleanup errors
  When unwrapOutcome runs
  Then the scenario value is returned unchanged
  */
  it.each<[string, IScenarioRunOutcome<number>, number]>([
    ['number', { scenario: { status: 'fulfilled', value: 7 }, cleanupErrors: [] }, 7],
    ['zero', { scenario: { status: 'fulfilled', value: 0 }, cleanupErrors: [] }, 0],
  ])('should return a fulfilled %s result', (_name, outcome, expected) => {
    expect(unwrapOutcome(outcome)).toBe(expected);
  });

  /*
  Scenario: Rethrowing a scenario error when cleanup succeeds
  Given a rejected scenario outcome with no cleanup errors
  When unwrapOutcome runs
  Then the original scenario error is thrown
  */
  it('should rethrow a scenario error after successful cleanup', () => {
    const error = captureError(() =>
      unwrapOutcome({ scenario: { status: 'rejected', error: scenarioError }, cleanupErrors: [] })
    );

    expect(error).toBe(scenarioError);
  });

  /*
  Scenario: Rethrowing one cleanup error from a fulfilled scenario
  Given one cleanup error and no scenario error
  When unwrapOutcome runs
  Then that cleanup error is thrown directly
  */
  it('should rethrow a single cleanup error', () => {
    const error = captureError(() =>
      unwrapOutcome({
        scenario: { status: 'fulfilled', value: 1 },
        cleanupErrors: [firstCleanupError],
      })
    );

    expect(error).toBe(firstCleanupError);
  });

  /*
  Scenario: Aggregating multiple cleanup errors from a fulfilled scenario
  Given two cleanup errors and no scenario error
  When unwrapOutcome runs
  Then it throws an AggregateError with the cleanup-only message
  */
  it('should aggregate multiple cleanup errors', () => {
    const error = captureError<AggregateError>(() =>
      unwrapOutcome({
        scenario: { status: 'fulfilled', value: 1 },
        cleanupErrors: [firstCleanupError, secondCleanupError],
      })
    );

    expect(error).toBeInstanceOf(AggregateError);
    expect(error.errors).toEqual([firstCleanupError, secondCleanupError]);
    expect(error.message).toBe('runInScope cleanup failed');
  });

  /*
  Scenario: Aggregating scenario and cleanup errors together
  Given a rejected scenario with one or two cleanup errors
  When unwrapOutcome runs
  Then it throws an AggregateError listing the scenario error first
  */
  it.each<[string, readonly unknown[], readonly unknown[]]>([
    ['one cleanup error', [firstCleanupError], [scenarioError, firstCleanupError]],
    [
      'two cleanup errors',
      [firstCleanupError, secondCleanupError],
      [scenarioError, firstCleanupError, secondCleanupError],
    ],
  ])('should aggregate scenario and %s', (_name, cleanupErrors, expectedErrors) => {
    const error = captureError<AggregateError>(() =>
      unwrapOutcome({
        scenario: { status: 'rejected', error: scenarioError },
        cleanupErrors,
      })
    );

    expect(error).toBeInstanceOf(AggregateError);
    expect(error.errors).toEqual(expectedErrors);
    expect(error.message).toBe('runInScope failed: scenario and cleanup errors');
  });
});
