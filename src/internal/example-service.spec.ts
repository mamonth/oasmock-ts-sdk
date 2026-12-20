/*
Scenario: Managing example lifecycle and ledger orchestration
Given mocked HTTP collaborators and the real cleanup orchestration
When example service operations run
Then IDs are tracked, deletion errors are wrapped, and cleanup updates the ledger
*/

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OASMockApiError, OASMockValidationError } from '../errors';
import { captureRejection } from '../test-support/errors';
import { ExampleIdStore } from './example-id-store';
import { ExampleService, type IExampleServiceInit } from './example-service';

type TExampleClient = IExampleServiceInit['client'];

const client = {
  createExample: vi.fn(),
  deleteExample: vi.fn(),
};

function serviceWith(init: Partial<IExampleServiceInit> = {}): ExampleService {
  return new ExampleService({
    client: client as unknown as TExampleClient,
    trackExamples: true,
    ...init,
  });
}

beforeEach(() => {
  client.createExample.mockReset();
  client.deleteExample.mockReset();
});

describe('ExampleService.add', () => {
  /*
  Scenario: Tracking a successfully created example ID
  Given a createExample success response with an ID
  When add runs with tracking enabled
  Then the ID is returned and stored in the ledger
  */
  it('should return and track a created example ID', async () => {
    const service = serviceWith();
    client.createExample.mockResolvedValue({ success: true, id: 'example-1' });

    await expect(service.add({ path: '/test', response: { code: 200 } })).resolves.toBe(
      'example-1'
    );
    expect(service.exampleIds.has('example-1')).toBe(true);
  });

  /*
  Scenario: Skipping ledger tracking when disabled
  Given a createExample success response and tracking disabled
  When add runs
  Then the ID is returned without being stored
  */
  it('should not track IDs when tracking is disabled', async () => {
    const service = serviceWith({ trackExamples: false });
    client.createExample.mockResolvedValue({ success: true, id: 'example-1' });

    await expect(service.add({ path: '/test', response: { code: 200 } })).resolves.toBe(
      'example-1'
    );
    expect(service.exampleIds.size).toBe(0);
  });

  /*
  Scenario: Wrapping failed example creation
  Given failed responses with and without a server message
  When add runs
  Then it rejects with OASMockApiError with the documented message and details
  */
  it.each<[string, unknown, string]>([
    [
      'server message',
      { success: false, message: 'schema mismatch' },
      'Failed to set example: schema mismatch',
    ],
    ['unknown failure', { success: false }, 'Failed to set example: Unknown error'],
    ['primitive failure', 'nope', 'Failed to set example: Unknown error'],
  ])('should wrap %s create failures', async (_name, response, message) => {
    const service = serviceWith();
    client.createExample.mockResolvedValue(response);

    const failure = await captureRejection(() =>
      service.add({ path: '/test', response: { code: 200 } })
    );

    expect(failure).toBeInstanceOf(OASMockApiError);
    expect((failure as Error).message).toBe(message);
    expect((failure as OASMockApiError).details).toBe(response);
  });

  /*
  Scenario: Rejecting success responses without a usable ID
  Given success responses with missing, numeric, or empty IDs
  When add runs
  Then it rejects with OASMockApiError and tracks nothing
  */
  it.each<[string, unknown]>([
    ['missing id', { success: true }],
    ['numeric id', { success: true, id: 42 }],
    ['empty id', { success: true, id: '   ' }],
  ])('should reject success with %s', async (_name, response) => {
    const service = serviceWith();
    client.createExample.mockResolvedValue(response);

    const failure = await captureRejection(() =>
      service.add({ path: '/test', response: { code: 200 } })
    );

    expect(failure).toBeInstanceOf(OASMockApiError);
    expect((failure as Error).message).toBe('Example created but no ID returned');
    expect(service.exampleIds.size).toBe(0);
  });
});

describe('ExampleService.delete', () => {
  /*
  Scenario: Removing a tracked example on 2xx or 404
  Given tracked IDs and successful delete statuses
  When delete runs
  Then the IDs are untracked after each call
  */
  it.each([200, 204, 404])('should delete and untrack on status %s', async (status) => {
    const store = new ExampleIdStore().add('example-1');
    const service = serviceWith({ ledger: store });
    client.deleteExample.mockResolvedValue({ status, error: undefined });

    await service.delete('example-1');

    expect(store.has('example-1')).toBe(false);
  });

  /*
  Scenario: Keeping a tracked example when delete fails
  Given a tracked ID and a non-success server status
  When delete runs
  Then it rejects with an ID-bearing OASMockApiError and keeps the ID tracked
  */
  it('should keep the ID tracked on a server failure status', async () => {
    const store = new ExampleIdStore().add('example-1');
    const service = serviceWith({ ledger: store });
    const details = { error: 'boom' };
    client.deleteExample.mockResolvedValue({ status: 500, error: details });

    const failure = await captureRejection(() => service.delete('example-1'));

    expect(failure).toBeInstanceOf(OASMockApiError);
    expect(failure).toMatchObject({
      message: 'Failed to delete example: example-1 (status 500)',
      status: 500,
      details,
      exampleId: 'example-1',
    });
    expect(store.has('example-1')).toBe(true);
  });

  /*
  Scenario: Wrapping a transport rejection during delete
  Given a delete that rejects with an Error or non-Error reason
  When delete runs
  Then the thrown OASMockApiError names the example and preserves the cause
  */
  it.each<[string, unknown, string]>([
    ['Error', new Error('offline'), 'Failed to delete example: ex: offline'],
    ['string', 'offline', 'Failed to delete example: ex: offline'],
  ])('should wrap a %s transport rejection', async (_name, reason, message) => {
    const service = serviceWith();
    client.deleteExample.mockRejectedValue(reason);

    const failure = await captureRejection(() => service.delete('ex'));

    expect(failure).toBeInstanceOf(OASMockApiError);
    expect((failure as Error).message).toBe(message);
    expect((failure as OASMockApiError).cause).toBe(reason);
  });

  /*
  Scenario: Rejecting an empty example ID
  Given an empty or whitespace example ID
  When delete runs
  Then validation fails before any HTTP call
  */
  it.each(['', '   '])('should reject empty example ID %j', async (exampleId) => {
    const service = serviceWith();

    const failure = await captureRejection(() => service.delete(exampleId));

    expect(failure).toBeInstanceOf(OASMockValidationError);
    expect(client.deleteExample).not.toHaveBeenCalled();
  });
});

describe('ExampleService.clear', () => {
  /*
  Scenario: Removing successfully cleaned IDs from the ledger
  Given a snapshot of tracked IDs and successful delete responses
  When clear runs
  Then every ID is deleted, removed from the ledger, and returned
  */
  it('should remove deleted IDs and return them', async () => {
    const store = new ExampleIdStore().add('a').add('b');
    const service = serviceWith({ ledger: store });
    client.deleteExample.mockResolvedValue({ status: 200, error: undefined });

    await expect(service.clear()).resolves.toEqual({ deleted: ['a', 'b'] });
    expect(store.snapshot()).toEqual([]);
  });

  /*
  Scenario: Reporting partial cleanup failures after removing successes
  Given successful and failed deletion responses
  When clear runs
  Then successfully deleted IDs leave the ledger and failures reject with AggregateError
  */
  it('should remove successes and reject with AggregateError on failures', async () => {
    const store = new ExampleIdStore().add('ok').add('bad');
    const service = serviceWith({ ledger: store });
    client.deleteExample.mockImplementation(async (id: string) =>
      id === 'ok' ? { status: 200, error: undefined } : { status: 500, error: { error: 'boom' } }
    );

    const reason = await captureRejection(() => service.clear());

    expect(reason).toBeInstanceOf(AggregateError);
    const failures = (reason as AggregateError).errors;
    expect(failures).toHaveLength(1);
    expect(failures[0]).toBeInstanceOf(OASMockApiError);
    expect(failures[0]).toMatchObject({
      message: 'Failed to delete example: bad (status 500)',
      status: 500,
      exampleId: 'bad',
    });
    expect(store.snapshot()).toEqual(['bad']);
  });

  /*
  Scenario: Deleting every tracked ID through the client boundary
  Given two tracked IDs and successful delete responses
  When clear runs
  Then the client deletes each ID with an abort signal
  */
  it('should delete every tracked ID through the client with an abort signal', async () => {
    const store = new ExampleIdStore().add('a').add('b');
    const service = serviceWith({ ledger: store });
    const requests: Array<[string, AbortSignal | undefined]> = [];
    client.deleteExample.mockImplementation(async (id: string, signal?: AbortSignal) => {
      requests.push([id, signal]);
      return { status: 200, error: undefined };
    });

    await expect(service.clear()).resolves.toEqual({ deleted: ['a', 'b'] });

    expect(requests).toEqual([
      ['a', expect.any(AbortSignal)],
      ['b', expect.any(AbortSignal)],
    ]);
    expect(store.snapshot()).toEqual([]);
  });
});
