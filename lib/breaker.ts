import type { Service } from './status';

/**
 * Skips a service that has stopped answering, so a person at the kiosk does not sit through the full wait on every turn
 * while a vendor is down. Each service already has a fallback (the offline rules, the browser's listening, the browser's
 * voice); this only decides to use it at once instead of after the timeout.
 *
 * After BREAKER_FAILURES failures in a row (the call hung until its timeout, could not connect, or got a server error),
 * the service is skipped for BREAKER_PAUSE_MS. After the pause it is tried again: one answer brings it back, one more failure
 * skips it for another pause. Any answer resets the count. An answer that was not usable (a bad or unfit model label, a line
 * the voice refused) is still an answer: the service is up. A call the app called off itself counts as nothing.
 *
 * One switch per service and per browser tab, in memory only: nothing is stored and the server keeps no state.
 */
export const BREAKER_FAILURES = 2;
export const BREAKER_PAUSE_MS = 120_000;

export class Breaker {
  private fails = 0;
  /** Skipped until this time (ms); null while the service is in use. */
  private until: number | null = null;
  private readonly failures: number;
  private readonly pauseMs: number;
  private readonly now: () => number;

  constructor(opts: { failures?: number; pauseMs?: number; now?: () => number } = {}) {
    this.failures = opts.failures ?? BREAKER_FAILURES;
    this.pauseMs = opts.pauseMs ?? BREAKER_PAUSE_MS;
    this.now = opts.now ?? (() => Date.now());
  }

  /** Whether to call the service now: false while it is skipped, true again once the pause is over (the retry). */
  allow(): boolean {
    return this.until === null || this.now() >= this.until;
  }

  /** The outcome of a call that was let through: true if the service answered, false if it hung, could not connect or failed. */
  report(answered: boolean): void {
    if (answered) {
      this.fails = 0;
      this.until = null;
      return;
    }
    const t = this.now();
    if (this.until !== null) {
      // After the pause this was the retry: skip it for another pause. During the pause it is a call sent before: nothing new.
      if (t >= this.until) this.until = t + this.pauseMs;
      return;
    }
    if (++this.fails >= this.failures) {
      this.fails = 0;
      this.until = t + this.pauseMs;
    }
  }

  /** Back to the start: in use, no failures counted. */
  reset(): void {
    this.fails = 0;
    this.until = null;
  }
}

/** This tab's switches, one per service. */
export const breakers: Record<Service, Breaker> = { llm: new Breaker(), stt: new Breaker(), tts: new Breaker() };
