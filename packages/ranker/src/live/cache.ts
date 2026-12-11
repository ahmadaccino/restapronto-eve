/**
 * Small file-backed cache for the live data sources.
 *
 * Every external call in the live pipeline (Overpass discovery, Firecrawl menu
 * extraction, ORS travel times) costs either rate limit or credits, so each one
 * is keyed by a hash of its inputs and reused until it expires. The cache is
 * deliberately dumb: one JSON file per entry, written atomically, never throws.
 * A cache miss is always safe — the caller just pays for the call again.
 *
 * Bun has no synchronous file read (a `BunFile` is a lazily-loaded `Blob`), so
 * reads and writes are promise-based here; every caller is already async.
 */

export function cacheDir(): string {
  return Bun.env.RP_CACHE_DIR ?? `${process.cwd()}/.eve/cache`;
}

export function cacheKey(parts: unknown): string {
  return new Bun.CryptoHasher("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 40);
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
    const file = Bun.file(`${dirFor(namespace)}/${key}.json`);
    if (!(await file.exists())) return undefined;
    const entry = (await file.json()) as CacheEntry<T>;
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
    // Bun.write creates the parent directory; the temp file plus `mv` keeps a
    // concurrent reader from seeing a half-written entry.
    const temp = `${path}.${process.pid}.tmp`;
    await Bun.write(temp, JSON.stringify(entry));
    await Bun.$`mv ${temp} ${path}`.quiet();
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
  await Bun.$`rm -rf ${target}`.nothrow().quiet();
}
