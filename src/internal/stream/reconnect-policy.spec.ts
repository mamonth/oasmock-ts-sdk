import { describe, expect, it } from 'vitest';
import {
  RECONNECT_BASE_DELAY_MS,
  RECONNECT_MAX_DELAY_MS,
  ReconnectPolicy,
  SLOW_SUBSCRIBER_MIN_RECONNECT_DELAY_MS,
} from './reconnect-policy';

describe('ReconnectPolicy', () => {
  /*
  Scenario: Producing an exponential reconnect delay sequence capped at the maximum
  Given a fresh reconnect policy and repeated close events
  When nextDelay is called repeatedly
  Then delays double from the base and cap at the configured maximum
  */
  it('should produce an exponential delay sequence capped at the maximum', () => {
    const policy = new ReconnectPolicy();
    const sequence = Array.from({ length: 8 }, () => policy.nextDelay());

    expect(sequence).toEqual([
      RECONNECT_BASE_DELAY_MS,
      1000,
      2000,
      4000,
      8000,
      16000,
      RECONNECT_MAX_DELAY_MS,
      RECONNECT_MAX_DELAY_MS,
    ]);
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
    policy.nextDelay(1013);
    policy.reset();

    expect(policy.nextDelay()).toBe(RECONNECT_BASE_DELAY_MS);
  });

  /*
  Scenario: Preserving the slow-subscriber minimum delay across failed retries
  Given a policy that handled a 1013 slow-subscriber close
  When subsequent reconnect attempts fail
  Then delays never drop below the slow-subscriber minimum floor
  */
  it('should keep the slow-subscriber minimum floor across attempts', () => {
    const policy = new ReconnectPolicy();
    const delays = Array.from({ length: 5 }, (_, index) =>
      policy.nextDelay(index === 0 ? 1013 : undefined)
    );

    expect(delays).toEqual([
      SLOW_SUBSCRIBER_MIN_RECONNECT_DELAY_MS,
      SLOW_SUBSCRIBER_MIN_RECONNECT_DELAY_MS,
      SLOW_SUBSCRIBER_MIN_RECONNECT_DELAY_MS,
      SLOW_SUBSCRIBER_MIN_RECONNECT_DELAY_MS,
      8000,
    ]);
  });
});
