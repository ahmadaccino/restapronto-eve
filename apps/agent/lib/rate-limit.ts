/**
 * A small sliding-window limit, held in memory.
 *
 * Every chat turn spends model and search credits, and the page has no login.
 * Each server instance counts on its own, so this slows a runaway client down
 * rather than enforcing an exact quota.
 */
export function rateLimiter(options: { limit: number; windowMs: number; maxKeys?: number }) {
  const hits = new Map<string, number[]>();
  return function allow(key: string, now = Date.now()): boolean {
    const recent = (hits.get(key) ?? []).filter((at) => now - at < options.windowMs);
    if (recent.length >= options.limit) {
      hits.set(key, recent);
      return false;
    }
    recent.push(now);
    hits.delete(key);
    hits.set(key, recent);
    if (hits.size > (options.maxKeys ?? 5_000)) hits.delete(hits.keys().next().value as string);
    return true;
  };
}
