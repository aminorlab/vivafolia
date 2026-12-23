// "Rate-limit per IP in memory (don't store the IP)" (ADMIN.md, Public API). Each Worker keeps its own short list in
// memory, which is enough to stop one person from flooding the Inbox; it is gone when the Worker restarts, and
// nothing about anyone is written to the database.

export interface Limiter {
  /** Counts one try for `key`. `retryAfter` is in seconds, only when the try is refused. */
  hit(key: string, now?: number): { ok: true } | { ok: false; retryAfter: number };
}

export function createLimiter(max: number, windowMs: number): Limiter {
  const tries = new Map<string, number[]>();
  return {
    hit(key, now = Date.now()) {
      const recent = (tries.get(key) ?? []).filter((t) => now - t < windowMs);
      if (recent.length >= max) {
        tries.set(key, recent);
        return { ok: false, retryAfter: Math.ceil((recent[0]! + windowMs - now) / 1000) };
      }
      recent.push(now);
      tries.set(key, recent);
      // Forget people who have stopped, so the list cannot grow without end.
      if (tries.size > 5000) {
        for (const [k, list] of tries) if (list.every((t) => now - t >= windowMs)) tries.delete(k);
      }
      return { ok: true };
    },
  };
}

/** Five messages in a quarter of an hour is plenty for a person, and too few for a script. */
export const submissionLimiter = createLimiter(5, 15 * 60 * 1000);
