/**
 * Scenario wrapper target: a scope whose cleanup and stream resources must be
 * released after a scenario completes.
 */
export interface IScenarioScope {
  clearExamples(): Promise<unknown>;
  close(): void;
}

/**
 * Result of running a scenario, distinguishing a thrown `undefined` from a
 * fulfilled `undefined` result.
 */
export type TScenarioOutcome<T> =
  | { readonly status: 'fulfilled'; readonly value: T }
  | { readonly status: 'rejected'; readonly error: unknown };

/**
 * Captured scenario result plus any cleanup errors in execution order.
 */
export interface IScenarioRunOutcome<T> {
  readonly scenario: TScenarioOutcome<T>;
  readonly cleanupErrors: readonly unknown[];
}

async function runScenario<T, S extends IScenarioScope>(
  scenario: (scope: S) => Promise<T> | T,
  scope: S
): Promise<TScenarioOutcome<T>> {
  try {
    return { status: 'fulfilled', value: await scenario(scope) };
  } catch (error) {
    return { status: 'rejected', error };
  }
}

async function cleanupScope(scope: IScenarioScope): Promise<unknown[]> {
  const errors: unknown[] = [];
  try {
    await scope.clearExamples();
  } catch (error) {
    errors.push(error);
  }
  try {
    scope.close();
  } catch (error) {
    errors.push(error);
  }
  return errors;
}

/**
 * Runs a scenario and always attempts example cleanup followed by stream
 * closure, capturing every error instead of short-circuiting.
 */
export async function runScenarioAndCleanup<T, S extends IScenarioScope>(
  scenario: (scope: S) => Promise<T> | T,
  scope: S
): Promise<IScenarioRunOutcome<T>> {
  const scenarioOutcome = await runScenario(scenario, scope);
  const cleanupErrors = await cleanupScope(scope);
  return { scenario: scenarioOutcome, cleanupErrors };
}

/**
 * Applies `runInScope` error precedence: combined scenario+cleanup failures
 * become an AggregateError, cleanup-only failures keep their single error or
 * aggregate multiple errors, and a successful scenario returns its value.
 */
export function unwrapOutcome<T>(outcome: IScenarioRunOutcome<T>): T {
  const { scenario, cleanupErrors } = outcome;

  if (scenario.status === 'rejected') {
    if (cleanupErrors.length > 0) {
      throw new AggregateError(
        [scenario.error, ...cleanupErrors],
        'runInScope failed: scenario and cleanup errors'
      );
    }
    throw scenario.error;
  }

  if (cleanupErrors.length === 1) throw cleanupErrors[0];
  if (cleanupErrors.length > 1) {
    throw new AggregateError(cleanupErrors, 'runInScope cleanup failed');
  }
  return scenario.value;
}
