export const RECONNECT_BASE_DELAY_MS = 500;
export const RECONNECT_MAX_DELAY_MS = 30_000;
export const SLOW_SUBSCRIBER_CLOSE_CODE = 1013;
export const SLOW_SUBSCRIBER_MIN_RECONNECT_DELAY_MS = 5_000;
export const NORMAL_CLOSE_CODE = 1000;

/**
 * Exponential reconnect timing policy: delays start at
 * RECONNECT_BASE_DELAY_MS (500ms), double per failed/closed attempt, and cap
 * at RECONNECT_MAX_DELAY_MS (30s). A slow-subscriber close (1013) raises a
 * minimum delay floor of 5s that persists across failed reconnect attempts.
 * A successful socket open or subscribed control frame resets both the
 * attempt counter and the floor.
 */
export class ReconnectPolicy {
  private attempt = 0;
  private minimumDelayMs = 0;

  /**
   * Returns the delay before the next reconnect attempt and advances the
   * attempt counter. Pass the close code when handling a close so slow
   * subscriber closes raise the minimum delay floor.
   */
  nextDelay(closeCode?: number): number {
    if (closeCode === SLOW_SUBSCRIBER_CLOSE_CODE) {
      this.minimumDelayMs = Math.max(this.minimumDelayMs, SLOW_SUBSCRIBER_MIN_RECONNECT_DELAY_MS);
    }
    const exponent = Math.min(this.attempt, 10);
    const exponential = Math.min(RECONNECT_BASE_DELAY_MS * 2 ** exponent, RECONNECT_MAX_DELAY_MS);
    this.attempt += 1;
    return Math.max(exponential, this.minimumDelayMs);
  }

  reset(): void {
    this.attempt = 0;
    this.minimumDelayMs = 0;
  }
}
