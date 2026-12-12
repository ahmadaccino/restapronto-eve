/**
 * Small file-backed cache for the live data sources.
 *
 * Every external call in the live pipeline (Overpass discovery, Firecrawl menu
 * extraction, ORS travel times) costs either rate limit or credits, so each one
 * is keyed by a hash of its inputs and reused until it expires. The cache is
 * deliberately dumb: one JSON file per entry, written atomically, never throws.
 * A cache miss is always safe — the caller just pays for the call again.
 *
 * Runtime-agnostic on purpose: the agent runs on Vercel's Node.js function
 * runtime, so this uses `node:fs/promises` and `node:crypto` rather than Bun's
 * file globals. It works the same under Bun locally. On Vercel the deployment
 * filesystem is read-only, so the default directory is the one writable path,
 * `os.tmpdir()`; locally it stays `.eve/cache` next to the state.
 */

import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";

export function cacheDir(): string {
  const configured = process.env.RP_CACHE_DIR;
  if (configured) return configured;
  // A serverless function's only writable path is /tmp; the repo checkout is
  // mounted read-only at /var/task.
  if (process.env.VERCEL) return `${tmpdir()}/rp-cache`;
  return `${process.cwd()}/.eve/cache`;
}

export function cacheKey(parts: unknown): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 40);
}

interface CacheEntry<T> {
  createdAt: number;
  expiresAt: number;
  value: T;
}

function dirFor(namespace: string): string {
  const safeNamespace = namespace.replace(/[^a-zA-Z0-9_-]/g, "_");
  return `${cacheDir()}/${safeNamespace}`;
}

export async function readCache<T>(namespace: string, key: string): Promise<T | undefined> {
  try {
    const text = await readFile(`${dirFor(namespace)}/${key}.json`, "utf8");
    const entry = JSON.parse(text) as CacheEntry<T>;
    if (typeof entry.expiresAt !== "number" || entry.expiresAt <= Date.now()) return undefined;
    return entry.value;
  } catch {
    return undefined;
  }
}

export async function writeCache<T>(
  namespace: string,
  key: string,
  value: T,
  ttlMs: number,
): Promise<void> {
  try {
    const path = `${dirFor(namespace)}/${key}.json`;
    const entry: CacheEntry<T> = {
      createdAt: Date.now(),
      expiresAt: Date.now() + ttlMs,
      value,
    };
    // The temp file plus `rename` keeps a concurrent reader from seeing a
    // half-written entry. `mkdir` is recursive so the first write creates the
    // namespace; a read-only filesystem still lands in the catch below.
    await mkdir(dirFor(namespace), { recursive: true });
    const temp = `${path}.${process.pid}.tmp`;
    await writeFile(temp, JSON.stringify(entry));
    await rename(temp, path);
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
  const hit = await readCache<T>(namespace, key);
  if (hit !== undefined) return { value: hit, hit: true };
  const value = await compute();
  await writeCache(namespace, key, value, ttlMs);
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

export async function clearCache(namespace?: string): Promise<void> {
  // Kept tiny on purpose: only used by tests and the CLI's --clear-cache flag.
  const target = namespace ? `${cacheDir()}/${namespace}` : cacheDir();
  await rm(target, { recursive: true, force: true }).catch(() => {
    // Nothing to clear.
  });
}
