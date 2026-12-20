import type { HttpClient } from '../client/http';
import { errorMessage, extractErrorReason, OASMockApiError } from '../errors';
import type { IExampleCleanupResult, IExampleIds } from '../types';
import { isSuccessResponse } from './api-result';
import { cleanupExamples, deletionError, resolveCleanupPlan } from './example-cleanup';
import { ExampleIdStore } from './example-id-store';
import { assertRequiredString, isRecord } from './guards';

export interface IExampleLedger extends IExampleIds {
  snapshot(): string[];
  removeMany(ids: Iterable<string>): void;
}

/**
 * Collaborators and options for the example lifecycle service.
 */
export interface IExampleServiceInit {
  readonly client: Pick<HttpClient, 'createExample' | 'deleteExample'>;
  readonly trackExamples: boolean;
  readonly ledger?: IExampleLedger;
}

/**
 * Treats 2xx and already-absent (404) examples as successfully deleted.
 */
function isDeleteSuccess(status: number | undefined): boolean {
  return status === 404 || (status !== undefined && status >= 200 && status < 300);
}

/**
 * Describes a failed delete using its status, or the transport reason when no
 * status was received.
 */
function deleteFailureDetail(status: number | undefined, error: unknown): string {
  if (status !== undefined) return ` (status ${status})`;
  const reason = extractErrorReason(error);
  return reason === undefined ? ' (status unknown)' : `: ${reason}`;
}

/**
 * Owns example registration, deletion, cleanup, and the local ID ledger.
 */
export class ExampleService {
  private readonly client: IExampleServiceInit['client'];
  private readonly trackExamples: boolean;
  private readonly ledger: IExampleLedger;

  constructor(init: IExampleServiceInit) {
    this.client = init.client;
    this.trackExamples = init.trackExamples;
    this.ledger = init.ledger ?? new ExampleIdStore();
  }

  /**
   * Client-based ledger of example IDs created through this service.
   */
  get exampleIds(): IExampleIds {
    return this.ledger;
  }

  /**
   * Registers a sync or async example on the server and tracks its ID when
   * tracking is enabled.
   */
  async add(request: Parameters<HttpClient['createExample']>[0]): Promise<string> {
    const response = await this.client.createExample(request);

    if (!isSuccessResponse(response)) {
      const message =
        isRecord(response) && typeof response.message === 'string'
          ? response.message
          : 'Unknown error';
      throw new OASMockApiError({
        message: `Failed to set example: ${message}`,
        details: response,
      });
    }

    const id = isRecord(response) ? response.id : undefined;
    if (typeof id !== 'string' || id.trim().length === 0) {
      throw new OASMockApiError({
        message: 'Example created but no ID returned',
        details: response,
      });
    }

    if (this.trackExamples) {
      this.ledger.add(id);
    }

    return id;
  }

  /**
   * Removes a dynamic example and untracks the ID on success or 404.
   */
  async delete(exampleId: string): Promise<void> {
    await this.deleteRemoteExample(exampleId);
    this.ledger.remove(exampleId);
  }

  /**
   * Deletes every example snapshotted from the ledger in fixed-size batches
   * sized by `batchSize` (with `concurrency` as a deprecated alias).
   * Successfully deleted IDs leave the ledger; failed IDs stay tracked for a
   * later retry.
   */
  async clear(
    options: Parameters<typeof resolveCleanupPlan>[0] = {}
  ): Promise<IExampleCleanupResult> {
    const plan = resolveCleanupPlan(options);
    const snapshot = this.ledger.snapshot();
    const outcome = await cleanupExamples(
      snapshot,
      (id, signal) => this.deleteRemoteExample(id, signal),
      plan
    );

    this.ledger.removeMany(outcome.deleted);

    if (outcome.failures.length > 0) {
      throw new AggregateError(
        outcome.failures.map((failure) => failure.error),
        `Failed to delete ${outcome.failures.length} example(s)`
      );
    }

    return { deleted: outcome.deleted };
  }

  /**
   * Deletes one example on the server. Success is decided by the HTTP status
   * alone: 2xx and 404 count, everything else throws. Every thrown error names
   * the example so bulk cleanup can attribute failures.
   */
  private async deleteRemoteExample(exampleId: string, signal?: AbortSignal): Promise<void> {
    assertRequiredString(exampleId, 'Example ID is required');

    let response: Awaited<ReturnType<HttpClient['deleteExample']>>;
    try {
      response = await this.client.deleteExample(exampleId, signal);
    } catch (cause) {
      throw deletionError({ exampleId, detail: `: ${errorMessage(cause)}`, cause });
    }

    if (!isDeleteSuccess(response.status)) {
      throw deletionError({
        exampleId,
        detail: deleteFailureDetail(response.status, response.error),
        cause: response.error,
        status: response.status,
        details: response.error,
      });
    }
  }
}
