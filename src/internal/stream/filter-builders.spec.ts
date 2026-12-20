/*
Scenario: Building stream subscription filters
Given event names, type kinds, and extra filter options
When buildEventFilters or buildTypeFilters is called
Then the matching selector fields are merged while type selectors stay pinned
*/

import { describe, expect, it } from 'vitest';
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
});

describe('buildTypeFilters', () => {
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
  Scenario: Building a type filter without options
  Given a type kind and no options
  When buildTypeFilters is called
  Then only the pinned type list is returned
  */
  it('should build a type-only filter', () => {
    expect(buildTypeFilters('push')).toEqual({ types: ['push'] });
  });
});
