/*
Scenario: Building stream subscription filters
Given event names, type kinds, and extra filter options
When buildEventFilters or buildTypeFilters is called
Then the matching selector fields are merged while type selectors stay pinned
*/

import { describe, expect, it } from 'vitest';
import { OASMockValidationError } from '../../errors';
import { captureError } from '../../test-support/errors';
import { STREAM_SELECTOR_TYPES } from './envelope-metadata';
import { buildEventFilters, buildTypeFilters } from './filter-builders';

describe('buildEventFilters', () => {
  /*
  Scenario: Building an event filter with options
  Given an event name and extra filters including options events
  When buildEventFilters is called
  Then the event name and option events are merged and types are pinned to event
  */
  it('should merge event names and extra options', () => {
    const filters = buildEventFilters('user.created', {
      events: ['user.updated', 'user.created'],
      methods: 'POST',
    });

    expect(filters).toEqual({
      events: ['user.updated', 'user.created'],
      methods: 'POST',
      types: ['event'],
    });
  });

  /*
  Scenario: Building an event filter without options
  Given an event name and no options
  When buildEventFilters is called
  Then the event name is wrapped and types are pinned to event
  */
  it.each([
    ['user.created', ['user.created']],
    ['', ['']],
    ['*', ['*']],
  ] as const)('should build filters for event name %j', (event, expectedEvents) => {
    expect(buildEventFilters(event)).toEqual({
      events: [...expectedEvents],
      types: ['event'],
    });
  });

  /*
  Scenario: Rejecting a non-string event selector
  Given a non-string event selector value
  When buildEventFilters is called
  Then it throws OASMockValidationError while empty string remains accepted
  */
  it.each<[string, unknown]>([
    ['number', 42],
    ['null', null],
  ])('should reject a non-string %s event selector', (_name, event) => {
    const error = captureError(() => buildEventFilters(event as string));

    expect(error).toBeInstanceOf(OASMockValidationError);
    expect((error as Error).message).toBe('Invalid event selector: expected a string');
  });
});

describe('buildTypeFilters', () => {
  /*
  Scenario: Building a type filter for every valid selector kind
  Given each known domain or control envelope type kind
  When buildTypeFilters is called
  Then the filter pins types to that single kind
  */
  it.each([...STREAM_SELECTOR_TYPES])('should build a type-only filter for %s', (kind) => {
    expect(buildTypeFilters(kind)).toEqual({ types: [kind] });
  });

  /*
  Scenario: Building a type filter with options
  Given a type kind and extra filters
  When buildTypeFilters is called
  Then the kind replaces any supplied types while preserving other options
  */
  it('should preserve options while pinning the type kind', () => {
    const options = { methods: ['GET'], types: 'response' } as Parameters<
      typeof buildTypeFilters
    >[1] &
      Record<string, unknown>;

    expect(buildTypeFilters('request', options)).toEqual({
      methods: ['GET'],
      types: ['request'],
    });
  });

  /*
  Scenario: Rejecting invalid type selectors
  Given empty, whitespace, non-string, or unknown type kind values
  When buildTypeFilters is called
  Then it throws OASMockValidationError without producing a filter
  */
  it.each<[string, unknown]>([
    ['empty', ''],
    ['whitespace', '   '],
    ['non-string', 42],
    ['unknown', 'unknown'],
    ['typo', 'requst'],
  ])('should reject %s type selectors', (_name, kind) => {
    const error = captureError(() => buildTypeFilters(kind as string));

    expect(error).toBeInstanceOf(OASMockValidationError);
    expect((error as Error).message).toContain(`Invalid type selector: ${String(kind)}.`);
  });
});
