import { describe, expect, it } from 'vitest';
import {
  NORMAL_CLOSE_CODE,
  RECONNECT_BASE_DELAY_MS,
  RECONNECT_MAX_DELAY_MS,
  ReconnectPolicy,
  SLOW_SUBSCRIBER_CLOSE_CODE,
  SLOW_SUBSCRIBER_MIN_RECONNECT_DELAY_MS,
} from './reconnect-policy';

function cappedDelay(attempt: number): number {
  return Math.min(RECONNECT_BASE_DELAY_MS * 2 ** attempt, RECONNECT_MAX_DELAY_MS);
}

describe('ReconnectPolicy', () => {
  /*
  Scenario: Exposing the reconnect timing contract defaults
  Given the shared reconnect policy constants
  When their values are read
  Then the contract defaults for base delay, cap, and close codes are stable
  */
  it('should expose the reconnect contract defaults', () => {
    expect(RECONNECT_BASE_DELAY_MS).toBe(500);
    expect(RECONNECT_MAX_DELAY_MS).toBe(30_000);
    expect(SLOW_SUBSCRIBER_MIN_RECONNECT_DELAY_MS).toBe(5_000);
    expect(SLOW_SUBSCRIBER_CLOSE_CODE).toBe(1013);
    expect(NORMAL_CLOSE_CODE).toBe(1000);
  });

  /*
  Scenario: Producing an exponential reconnect delay sequence capped at the maximum
  Given a fresh reconnect policy and repeated close events
  When nextDelay is called repeatedly
  Then delays double from the base and cap at the configured maximum
  */
  it('should produce an exponential delay sequence capped at the maximum', () => {
    const policy = new ReconnectPolicy();
    const sequence = Array.from({ length: 8 }, () => policy.nextDelay());

    expect(sequence).toEqual(Array.from({ length: 8 }, (_, attempt) => cappedDelay(attempt)));
  });

  /*
  Scenario: Resetting reconnect timing after a successful open or subscribed frame
  Given a policy advanced through several attempts and a slow-close floor
  When reset is called
  Then the next delay returns to the base delay
  */
  it('should reset attempts and the slow-subscriber floor', () => {
    const policy = new ReconnectPolicy();
    policy.nextDelay();
    policy.nextDelay();
    policy.nextDelay(SLOW_SUBSCRIBER_CLOSE_CODE);
    policy.reset();

    expect(policy.nextDelay()).toBe(RECONNECT_BASE_DELAY_MS);
  });

  /*
  Scenario: Preserving the slow-subscriber minimum delay across failed retries
  Given a policy that handled a slow-subscriber close
  When subsequent reconnect attempts fail
  Then delays never drop below the slow-subscriber minimum floor
  */
  it('should keep the slow-subscriber minimum floor across attempts', () => {
    const policy = new ReconnectPolicy();
    const delays = Array.from({ length: 5 }, (_, attempt) =>
      policy.nextDelay(attempt === 0 ? SLOW_SUBSCRIBER_CLOSE_CODE : undefined)
    );

    expect(delays).toEqual(
      Array.from({ length: 5 }, (_, attempt) =>
        Math.max(cappedDelay(attempt), SLOW_SUBSCRIBER_MIN_RECONNECT_DELAY_MS)
      )
    );
  });
});
