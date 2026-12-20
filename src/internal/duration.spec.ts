/*
Scenario: Parsing TDuration values into milliseconds and seconds
Given duration strings and numbers
When parseDurationToMs/parseDurationToSeconds/resolveTtlSeconds are called
Then convert with correct units or throw for invalid input
*/

import { describe, expect, it } from 'vitest';
import { OASMockValidationError } from '../errors';
import {
  parseDurationToMs,
  parseDurationToSeconds,
  resolveDelayMs,
  resolveDeliveryDelayMs,
  resolveIntervalMs,
  resolveTtlSeconds,
} from './duration';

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
  it('should parse minutes, hours, and days', () => {
    expect(parseDurationToMs('2m')).toBe(120000);
    expect(parseDurationToMs('1h')).toBe(3600000);
    expect(parseDurationToMs('1d')).toBe(86400000);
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
    expect(() => parseDurationToMs('soon')).toThrow('Invalid duration: soon');
  });

  /*
  Scenario: Rejecting negative numbers
  Given a negative number
  When parseDurationToMs is called
  Then throws
  */
  it('should throw for negative numbers', () => {
    expect(() => parseDurationToMs(-1)).toThrow('Invalid duration: -1');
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
  it('should resolve valid delays', () => {
    expect(resolveDelayMs(0)).toBe(0);
    expect(resolveDelayMs(1500)).toBe(1500);
    expect(resolveDelayMs('1500ms')).toBe(1500);
    expect(resolveDelayMs('2s')).toBe(2000);
    expect(resolveDelayMs('1m')).toBe(60000);
    expect(resolveDelayMs('0.1s')).toBe(100);
  });

  /*
  Scenario: Rounding fractional duration strings to whole milliseconds
  Given a duration string representing a fraction of a millisecond
  When resolveDelayMs is called
  Then rounds to the nearest whole millisecond
  */
  it('should round duration strings to whole milliseconds', () => {
    expect(resolveDelayMs('1.5ms')).toBe(2);
    expect(resolveDelayMs('0.4ms')).toBe(0);
  });

  /*
  Scenario: Rejecting invalid delay values
  Given fractional numbers, negatives, or over-bound values
  When resolveDelayMs is called
  Then throws
  */
  it('should reject invalid delays', () => {
    expect(() => resolveDelayMs(1.5)).toThrow('Invalid delay');
    expect(() => resolveDelayMs(-1)).toThrow('Invalid delay');
    expect(() => resolveDelayMs(86_400_001)).toThrow('Invalid delay');
    expect(() => resolveDelayMs('1h30s')).toThrow('Invalid duration');
  });
});

describe('resolveDeliveryDelayMs', () => {
  /*
  Scenario: Resolving valid delivery delays beyond the example delay bound
  Given non-negative integer milliseconds or duration strings over 24h
  When resolveDeliveryDelayMs is called
  Then returns whole milliseconds without a 24h upper bound
  */
  it('should resolve non-negative delays beyond 24h', () => {
    expect(resolveDeliveryDelayMs(0)).toBe(0);
    expect(resolveDeliveryDelayMs(86_400_001)).toBe(86_400_001);
    expect(resolveDeliveryDelayMs('25h')).toBe(90_000_000);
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
  it('should round duration strings to whole milliseconds', () => {
    expect(resolveDeliveryDelayMs('1.5ms')).toBe(2);
    expect(resolveDeliveryDelayMs('0.4ms')).toBe(0);
  });

  /*
  Scenario: Rejecting invalid delivery delays
  Given fractional, negative, non-finite, or malformed delays
  When resolveDeliveryDelayMs is called
  Then throws
  */
  it('should reject invalid delivery delays', () => {
    expect(() => resolveDeliveryDelayMs(1.5)).toThrow('Invalid delay');
    expect(() => resolveDeliveryDelayMs(-1)).toThrow('Invalid delay');
    expect(() => resolveDeliveryDelayMs(Number.POSITIVE_INFINITY)).toThrow('Invalid delay');
    expect(() => resolveDeliveryDelayMs('soon')).toThrow('Invalid duration');
  });
});

describe('resolveIntervalMs', () => {
  /*
  Scenario: Resolving valid intervals
  Given positive whole-millisecond values
  When resolveIntervalMs is called
  Then returns the interval
  */
  it('should resolve valid intervals', () => {
    expect(resolveIntervalMs(1)).toBe(1);
    expect(resolveIntervalMs('1s')).toBe(1000);
  });

  /*
  Scenario: Rejecting invalid intervals
  Given zero, negative, or fractional intervals
  When resolveIntervalMs is called
  Then throws
  */
  it('should reject invalid intervals', () => {
    expect(() => resolveIntervalMs(0)).toThrow('Invalid interval');
    expect(() => resolveIntervalMs(1.5)).toThrow('Invalid interval');
    expect(() => resolveIntervalMs('1.5ms')).toThrow('Invalid interval');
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
    expect(() => resolveTtlSeconds('500ms')).toThrow('ttl must be a whole number of seconds');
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
    expect(call).toThrow(OASMockValidationError);
  });
});
