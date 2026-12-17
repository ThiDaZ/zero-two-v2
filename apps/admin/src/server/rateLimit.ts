/**
 * In-memory login throttle: MAX_FAILURES wrong tries per key (IP) per window.
 * Per process only, which is fine for a single admin instance.
 */
export const MAX_FAILURES = 5;
export const WINDOW_MS = 15 * 60 * 1000;
const MAX_KEYS = 10_000;

interface Entry {
  failures: number;
  resetAt: number;
}

export class LoginThrottle {
  private readonly entries = new Map<string, Entry>();

  /** Milliseconds until the key may try again; 0 when allowed. */
  retryAfterMs(key: string, now = Date.now()): number {
    const e = this.entries.get(key);
    if (!e || e.resetAt <= now) return 0;
    return e.failures >= MAX_FAILURES ? e.resetAt - now : 0;
  }

  recordFailure(key: string, now = Date.now()): void {
    const e = this.entries.get(key);
    if (!e || e.resetAt <= now) {
      if (this.entries.size >= MAX_KEYS) this.prune(now);
      this.entries.set(key, { failures: 1, resetAt: now + WINDOW_MS });
    } else {
      e.failures += 1;
    }
  }

  reset(key: string): void {
    this.entries.delete(key);
  }

  private prune(now: number): void {
    for (const [k, e] of this.entries) if (e.resetAt <= now) this.entries.delete(k);
    // Still full (flood of distinct keys): drop the oldest half rather than grow forever.
    if (this.entries.size >= MAX_KEYS) {
      [...this.entries.keys()].slice(0, MAX_KEYS / 2).forEach((k) => this.entries.delete(k));
    }
  }
}

// Survives Next dev hot reloads.
const g = globalThis as typeof globalThis & { __ztLoginThrottle?: LoginThrottle };
export const loginThrottle = (g.__ztLoginThrottle ??= new LoginThrottle());
