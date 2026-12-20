/*
Scenario: Parsing TDuration values into milliseconds and seconds
Given duration strings and numbers
When parseDurationToMs/parseDurationToSeconds/resolveTtlSeconds are called
Then convert with correct units or throw for invalid input
*/

import { describe, expect, it } from 'vitest';
import { OASMockValidationError } from '../errors';
import { captureError } from '../test-support/errors';
import {
  parseDurationToMs,
  parseDurationToSeconds,
  resolveDelayMs,
  resolveDeliveryDelayMs,
  resolveIntervalMs,
  resolveTtlSeconds,
} from './duration';

const INVALID_DELAY = 'Invalid delay';
const INVALID_DURATION = 'Invalid duration';
const INVALID_INTERVAL = 'Invalid interval';

function expectDurationError(fn: () => unknown, message: string): void {
  const error = captureError<OASMockValidationError>(fn);

  expect(error).toBeInstanceOf(OASMockValidationError);
  expect(error.message).toContain(message);
}

describe('parseDurationToMs', () => {
  /*
  Scenario: Parsing millisecond strings
  Given a string like '500ms'
  When parseDurationToMs is called
  Then returns 500
  */
  it('should parse millisecond strings', () => {
    expect(parseDurationToMs('500ms')).toBe(500);
  });

  /*
  Scenario: Parsing second strings
  Given a string like '1s'
  When parseDurationToMs is called
  Then returns 1000
  */
  it('should parse second strings', () => {
    expect(parseDurationToMs('1s')).toBe(1000);
  });

  /*
  Scenario: Parsing larger unit strings
  Given strings like '2m', '1h', '1d'
  When parseDurationToMs is called
  Then returns the milliseconds equivalent
  */
  it.each([
    ['2m', 120000],
    ['1h', 3600000],
    ['1d', 86400000],
  ])('should parse %s to %s milliseconds', (value, expected) => {
    expect(parseDurationToMs(value)).toBe(expected);
  });

  /*
  Scenario: Treating numbers as milliseconds
  Given a number
  When parseDurationToMs is called
  Then returns the number unchanged
  */
  it('should treat numbers as milliseconds', () => {
    expect(parseDurationToMs(2500)).toBe(2500);
  });

  /*
  Scenario: Rejecting invalid strings
  Given a non-duration string
  When parseDurationToMs is called
  Then throws an informative error
  */
  it('should throw for invalid strings', () => {
    expectDurationError(() => parseDurationToMs('soon'), 'Invalid duration: soon');
  });

  /*
  Scenario: Rejecting negative numbers
  Given a negative number
  When parseDurationToMs is called
  Then throws
  */
  it('should throw for negative numbers', () => {
    expectDurationError(() => parseDurationToMs(-1), 'Invalid duration: -1');
  });

  /*
  Scenario: Rejecting non-string non-number millisecond durations
  Given null, undefined, boolean, object, array, or symbol values
  When parseDurationToMs is called
  Then throws OASMockValidationError instead of a raw TypeError
  */
  it.each([
    ['null', null],
    ['undefined', undefined],
    ['boolean', true],
    ['object', {}],
    ['array', []],
    ['symbol', Symbol('duration')],
  ])('should reject %s duration values', (_name, value) => {
    expect(() => parseDurationToMs(value as unknown as number)).toThrow(OASMockValidationError);
  });
});

describe('parseDurationToSeconds', () => {
  /*
  Scenario: Parsing a second string to seconds
  Given a string like '10s'
  When parseDurationToSeconds is called
  Then returns 10
  */
  it('should parse second strings', () => {
    expect(parseDurationToSeconds('10s')).toBe(10);
  });

  /*
  Scenario: Treating numbers as seconds
  Given a number
  When parseDurationToSeconds is called
  Then returns the number unchanged
  */
  it('should treat numbers as seconds', () => {
    expect(parseDurationToSeconds(60)).toBe(60);
  });

  /*
  Scenario: Rejecting non-string non-number second durations
  Given null, undefined, boolean, object, array, or symbol values
  When parseDurationToSeconds is called
  Then throws OASMockValidationError instead of a raw TypeError
  */
  it.each([
    ['null', null],
    ['undefined', undefined],
    ['boolean', false],
    ['object', {}],
    ['array', []],
    ['symbol', Symbol('duration')],
  ])('should reject %s duration values', (_name, value) => {
    expect(() => parseDurationToSeconds(value as unknown as number)).toThrow(
      OASMockValidationError
    );
  });
});

describe('resolveDelayMs', () => {
  /*
  Scenario: Resolving valid delay forms
  Given integer milliseconds or duration strings
  When resolveDelayMs is called
  Then returns whole milliseconds within bounds
  */
  it.each<[number | string, number]>([
    [0, 0],
    [1500, 1500],
    ['1500ms', 1500],
    ['2s', 2000],
    ['1m', 60000],
    ['0.1s', 100],
  ])('should resolve delay %s to %s milliseconds', (value, expected) => {
    expect(resolveDelayMs(value)).toBe(expected);
  });

  /*
  Scenario: Rounding fractional duration strings to whole milliseconds
  Given a duration string representing a fraction of a millisecond
  When resolveDelayMs is called
  Then rounds to the nearest whole millisecond
  */
  it.each([
    ['1.5ms', 2],
    ['0.4ms', 0],
  ])('should round delay duration %s to %s milliseconds', (value, expected) => {
    expect(resolveDelayMs(value)).toBe(expected);
  });

  /*
  Scenario: Rejecting invalid delay values
  Given fractional numbers, negatives, or over-bound values
  When resolveDelayMs is called
  Then throws
  */
  it.each<[number | string, string]>([
    [1.5, INVALID_DELAY],
    [-1, INVALID_DELAY],
    [86_400_001, INVALID_DELAY],
    ['1h30s', INVALID_DURATION],
  ])('should reject invalid delay %s', (value, message) => {
    expectDurationError(() => resolveDelayMs(value), message);
  });
});

describe('resolveDeliveryDelayMs', () => {
  /*
  Scenario: Resolving valid delivery delays beyond the example delay bound
  Given non-negative integer milliseconds or duration strings over 24h
  When resolveDeliveryDelayMs is called
  Then returns whole milliseconds without a 24h upper bound
  */
  it.each<[number | string, number]>([
    [0, 0],
    [86_400_001, 86_400_001],
    ['25h', 90_000_000],
  ])('should resolve delivery delay %s to %s milliseconds', (value, expected) => {
    expect(resolveDeliveryDelayMs(value)).toBe(expected);
  });

  /*
  Scenario: Accepting large safe-integer delivery delays beyond timer bounds
  Given large non-negative integer milliseconds within the safe integer range
  When resolveDeliveryDelayMs is called
  Then the value is preserved without a 24-hour or timer cap
  */
  it.each([
    [2_147_483_648],
    [Number.MAX_SAFE_INTEGER],
  ])('should preserve large delivery delay %s', (value) => {
    expect(resolveDeliveryDelayMs(value)).toBe(value);
  });

  /*
  Scenario: Rounding delivery duration strings to whole milliseconds
  Given a duration string representing a fraction of a millisecond
  When resolveDeliveryDelayMs is called
  Then rounds to the nearest whole millisecond
  */
  it.each([
    ['1.5ms', 2],
    ['0.4ms', 0],
  ])('should round delivery duration %s to %s milliseconds', (value, expected) => {
    expect(resolveDeliveryDelayMs(value)).toBe(expected);
  });

  /*
  Scenario: Rejecting invalid delivery delays
  Given fractional, negative, non-finite, or malformed delays
  When resolveDeliveryDelayMs is called
  Then throws
  */
  it.each<[number | string, string]>([
    [1.5, INVALID_DELAY],
    [-1, INVALID_DELAY],
    [Number.POSITIVE_INFINITY, INVALID_DELAY],
    ['soon', INVALID_DURATION],
  ])('should reject invalid delivery delay %s', (value, message) => {
    expectDurationError(() => resolveDeliveryDelayMs(value), message);
  });
});

describe('resolveIntervalMs', () => {
  /*
  Scenario: Resolving valid intervals
  Given positive whole-millisecond values
  When resolveIntervalMs is called
  Then returns the interval
  */
  it.each<[number | string, number]>([
    [1, 1],
    ['1s', 1000],
  ])('should resolve interval %s to %s milliseconds', (value, expected) => {
    expect(resolveIntervalMs(value)).toBe(expected);
  });

  /*
  Scenario: Rejecting invalid intervals
  Given zero, negative, or fractional intervals
  When resolveIntervalMs is called
  Then throws
  */
  it.each<[number | string]>([
    [0],
    [1.5],
    ['1.5ms'],
  ])('should reject invalid interval %s', (value) => {
    expectDurationError(() => resolveIntervalMs(value), INVALID_INTERVAL);
  });
});

describe('resolveTtlSeconds', () => {
  /*
  Scenario: Resolving a valid ttl string
  Given a string like '10s'
  When resolveTtlSeconds is called
  Then returns 10
  */
  it('should resolve whole-second strings', () => {
    expect(resolveTtlSeconds('10s')).toBe(10);
  });

  /*
  Scenario: Resolving a number ttl
  Given a number of seconds
  When resolveTtlSeconds is called
  Then returns the number unchanged
  */
  it('should resolve numeric seconds', () => {
    expect(resolveTtlSeconds(30)).toBe(30);
  });

  /*
  Scenario: Rejecting sub-second ttl
  Given '500ms'
  When resolveTtlSeconds is called
  Then throws because ttl must be whole seconds
  */
  it('should throw for sub-second ttl', () => {
    expectDurationError(() => resolveTtlSeconds('500ms'), 'ttl must be a whole number of seconds');
  });
});

describe('duration boundaries', () => {
  /*
  Scenario: Accepting the exact 24-hour example delay boundary
  Given 86400000 ms as a number or duration string
  When resolveDelayMs is called
  Then the maximum bound is accepted
  */
  it.each([
    86_400_000,
    '86400000ms',
    '24h',
  ] as const)('should accept the maximum delay %s', (value) => {
    expect(resolveDelayMs(value)).toBe(86_400_000);
  });

  /*
  Scenario: Accepting zero ttl seconds
  Given zero as a number or a zero-second duration string
  When resolveTtlSeconds is called
  Then zero is accepted as a whole number of seconds
  */
  it.each([0, '0s'] as const)('should accept zero ttl %s', (value) => {
    expect(resolveTtlSeconds(value)).toBe(0);
  });

  /*
  Scenario: Rejecting non-finite and fractional numeric boundaries
  Given NaN, Infinity, fractional delays, and fractional ttl
  When duration resolvers are called
  Then they throw OASMockValidationError
  */
  it.each<[string, () => number]>([
    ['NaN delay', () => resolveDelayMs(Number.NaN)],
    ['infinite delivery delay', () => resolveDeliveryDelayMs(Number.POSITIVE_INFINITY)],
    ['fractional delay', () => resolveDelayMs(1.5)],
    ['fractional ttl', () => resolveTtlSeconds(1.5)],
    ['fractional negative ttl', () => resolveTtlSeconds(-1.5)],
  ])('should reject %s', (_name, call) => {
    const error = captureError<OASMockValidationError>(call);

    expect(error).toBeInstanceOf(OASMockValidationError);
  });
});
