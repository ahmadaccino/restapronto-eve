import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * Small file-backed cache for the live data sources.
 *
 * Every external call in the live pipeline (Overpass discovery, Firecrawl menu
 * extraction, ORS travel times) costs either rate limit or credits, so each one
 * is keyed by a hash of its inputs and reused until it expires. The cache is
 * deliberately dumb: one JSON file per entry, written atomically, never throws.
 * A cache miss is always safe — the caller just pays for the call again.
 */

export function cacheDir(): string {
  return process.env.RP_CACHE_DIR ?? join(process.cwd(), ".eve", "cache");
}

export function cacheKey(parts: unknown): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 40);
}

interface CacheEntry<T> {
  createdAt: number;
  expiresAt: number;
  value: T;
}

function pathFor(namespace: string, key: string): string {
  const safeNamespace = namespace.replace(/[^a-zA-Z0-9_-]/g, "_");
  return join(cacheDir(), safeNamespace, `${key}.json`);
}

export function readCache<T>(namespace: string, key: string): T | undefined {
  try {
    const entry = JSON.parse(readFileSync(pathFor(namespace, key), "utf8")) as CacheEntry<T>;
    if (typeof entry.expiresAt !== "number" || entry.expiresAt <= Date.now()) return undefined;
    return entry.value;
  } catch {
    return undefined;
  }
}

export function writeCache<T>(namespace: string, key: string, value: T, ttlMs: number): void {
  try {
    const path = pathFor(namespace, key);
    mkdirSync(dirname(path), { recursive: true });
    const entry: CacheEntry<T> = {
      createdAt: Date.now(),
      expiresAt: Date.now() + ttlMs,
      value,
    };
    const temp = `${path}.${process.pid}.tmp`;
    writeFileSync(temp, JSON.stringify(entry));
    renameSync(temp, path);
  } catch {
    // Cache writes are best-effort: losing one never changes a result.
  }
}

/** Reads through the cache, or computes and stores the value. */
export async function cached<T>(
  namespace: string,
  key: string,
  ttlMs: number,
  compute: () => Promise<T>,
): Promise<{ value: T; hit: boolean }> {
  const hit = readCache<T>(namespace, key);
  if (hit !== undefined) return { value: hit, hit: true };
  const value = await compute();
  writeCache(namespace, key, value, ttlMs);
  return { value, hit: false };
}

export const TTL = {
  /** Restaurant listings change slowly; one day is conservative. */
  overpass: 24 * 60 * 60 * 1000,
  /** Menus change more often, but Firecrawl credits are the scarce resource. */
  firecrawl: 14 * 24 * 60 * 60 * 1000,
  /** Travel times are only used for one round; a week makes repeat demos free. */
  ors: 7 * 24 * 60 * 60 * 1000,
} as const;

export function clearCache(namespace?: string): void {
  // Kept tiny on purpose: only used by tests and the CLI's --clear-cache flag.
  const target = namespace ? join(cacheDir(), namespace) : cacheDir();
  rmSync(target, { recursive: true, force: true });
}
