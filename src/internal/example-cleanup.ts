import { EXAMPLE_CLEANUP_DEFAULTS, MAX_TIMER_MS } from '../constants';
import { OASMockApiError, OASMockValidationError, toError } from '../errors';
import type { IClearExamplesOptions, TDurationMs, TDurationString } from '../types';
import { parseDurationToMs } from './duration';
import { assertKnownKeys, isRecord } from './guards';
import { withTimeout } from './timeout';

const CLEANUP_OPTION_KEYS = ['batchSize', 'concurrency', 'timeout'] as const;

/**
 * Deletes a single example, honoring the provided abort signal.
 */
export type TDeleteExample = (id: string, signal: AbortSignal) => Promise<void>;

/**
 * Resolved cleanup limits shared by every batch.
 */
export interface ICleanupPlan {
  batchSize: number;
  timeoutMs: number;
}

/**
 * One failed deletion, tagged with the example it belongs to.
 */
export interface ICleanupFailure {
  id: string;
  error: Error;
}

/**
 * Outcome of a cleanup run. Callers decide whether failures are fatal.
 */
export interface ICleanupOutcome {
  deleted: string[];
  failures: ICleanupFailure[];
}

/**
 * Metadata used to build a deletion error naming the example it belongs to.
 */
export interface IDeletionErrorInit {
  exampleId: string;
  detail: string;
  cause?: unknown;
  status?: number;
  details?: unknown;
}

/**
 * Builds a deletion error that names the example it belongs to.
 */
export function deletionError(init: IDeletionErrorInit): OASMockApiError {
  const message = `Failed to delete example: ${init.exampleId}${init.detail}`;
  return new OASMockApiError({
    message,
    status: init.status,
    details: init.details,
    cause: init.cause,
    exampleId: init.exampleId,
  });
}

/**
 * Resolves an optional positive-integer value to its default.
 */
function resolvePositiveInteger(value: number | undefined, fallback: number, name: string): number {
  const resolved = value ?? fallback;

  if (!Number.isInteger(resolved) || resolved < 1) {
    throw new OASMockValidationError({ message: `${name} must be a positive integer` });
  }

  return resolved;
}

/**
 * Resolves a duration to a positive integer number of milliseconds.
 */
function resolveTimeout(value: TDurationString | TDurationMs | undefined): number {
  if (value === undefined) {
    return EXAMPLE_CLEANUP_DEFAULTS.TIMEOUT_MS;
  }

  const timeoutMs = parseDurationToMs(value);

  if (!Number.isInteger(timeoutMs) || timeoutMs < 1) {
    throw new OASMockValidationError({
      message: 'timeout must be a positive integer number of milliseconds',
    });
  }

  if (timeoutMs > MAX_TIMER_MS) {
    throw new OASMockValidationError({ message: `timeout must not exceed ${MAX_TIMER_MS} ms` });
  }

  return timeoutMs;
}

/**
 * Resolves the batch size, accepting the deprecated `concurrency` alias alone
 * but rejecting ambiguous options that specify both.
 */
function resolveBatchSize(options: IClearExamplesOptions): number {
  const { batchSize, concurrency } = options;
  if (batchSize !== undefined && concurrency !== undefined) {
    throw new OASMockValidationError({
      message: 'batchSize and deprecated concurrency are aliases; specify only batchSize',
    });
  }

  return resolvePositiveInteger(
    batchSize ?? concurrency,
    EXAMPLE_CLEANUP_DEFAULTS.BATCH_SIZE,
    'batchSize'
  );
}

/**
 * Resolves and validates cleanup options once per cleanup run.
 */
export function resolveCleanupPlan(options: IClearExamplesOptions = {}): ICleanupPlan {
  if (!isRecord(options)) {
    throw new OASMockValidationError({ message: 'Cleanup options must be an object' });
  }
  assertKnownKeys(options, CLEANUP_OPTION_KEYS, 'cleanup option key');
  const record = options as IClearExamplesOptions;
  return {
    batchSize: resolveBatchSize(record),
    timeoutMs: resolveTimeout(record.timeout),
  };
}

/**
 * Splits items into fixed-size batches.
 */
function chunk<T>(items: readonly T[], size: number): T[][] {
  const batches: T[][] = [];

  for (let start = 0; start < items.length; start += size) {
    batches.push(items.slice(start, start + size));
  }

  return batches;
}

/**
 * Runs one delete with a hard timeout. The timeout rejects independently of
 * the transport so a client that ignores the abort signal cannot hang cleanup.
 */
function deleteWithTimeout(
  id: string,
  deleteExample: TDeleteExample,
  timeoutMs: number
): Promise<void> {
  return withTimeout(
    (signal) => deleteExample(id, signal),
    timeoutMs,
    () => deletionError({ exampleId: id, detail: ` (timed out after ${timeoutMs}ms)` })
  );
}

/**
 * Deletes every given example in fixed-size concurrent batches.
 * Each attempt settles independently; a 404 is handled by `deleteExample` and
 * failures are returned for the caller to report.
 */
export async function cleanupExamples(
  ids: Iterable<string>,
  deleteExample: TDeleteExample,
  plan: ICleanupPlan
): Promise<ICleanupOutcome> {
  const deleted: string[] = [];
  const failures: ICleanupFailure[] = [];

  for (const batch of chunk([...ids], plan.batchSize)) {
    const settled = await Promise.allSettled(
      batch.map((id) => deleteWithTimeout(id, deleteExample, plan.timeoutMs))
    );

    for (const [index, result] of settled.entries()) {
      const id = batch[index];
      if (id === undefined) continue;
      if (result.status === 'fulfilled') {
        deleted.push(id);
      } else {
        failures.push({ id, error: toError(result.reason) });
      }
    }
  }

  return { deleted, failures };
}
