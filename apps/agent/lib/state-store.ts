import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname } from "node:path";
import { env } from "./env.js";

/**
 * Tiny JSON-document store for the round registry.
 *
 * Two backends, one interface:
 *   - **files** — `.eve/poc-state` on this machine (local dev, tests);
 *   - **Vercel Blob** — a private blob store on the deployment, because a
 *     serverless function's filesystem is read-only and thrown away between
 *     invocations.
 *
 * The backend is picked from the environment the platform provides: a connected
 * Blob store sets `BLOB_STORE_ID`, and the runtime carries `VERCEL_OIDC_TOKEN`,
 * so there is no secret to copy around. Nothing here is imported by a
 * `"use workflow"` body; callers reach it from inside `"use step"` functions or
 * HTTP route handlers.
 *
 * Scope: one JSON document per key, read-modify-write. Right for a demo with a
 * handful of groups; a production shape is one row per round in Postgres with a
 * transaction on the count.
 */
export interface StateStore {
  read<T>(key: string): Promise<T | undefined>;
  write(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
  keys(prefix: string): Promise<string[]>;
}

function stateDir(): string {
  if (env.RP_STATE_DIR) return env.RP_STATE_DIR;
  // Vercel mounts the deployment read-only; /tmp is the only writable path.
  // Production uses the Blob backend anyway, but a misconfigured deploy must
  // not crash on a filesystem write.
  if (process.env.VERCEL) return `${tmpdir()}/rp-state`;
  return `${process.cwd()}/.eve/poc-state`;
}

class FileStore implements StateStore {
  private pathFor(key: string): string {
    // Keys are already path-safe (see key helpers below); keep a second guard so
    // a stray ".." can never escape the state directory.
    const safe = key.replace(/\.\./g, "_").replace(/^\/+/, "");
    return `${stateDir()}/${safe}.json`;
  }

  async read<T>(key: string): Promise<T | undefined> {
    try {
      return JSON.parse(await readFile(this.pathFor(key), "utf8")) as T;
    } catch {
      return undefined;
    }
  }

  async write(key: string, value: unknown): Promise<void> {
    const path = this.pathFor(key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, JSON.stringify(value, null, 2));
  }

  async remove(key: string): Promise<void> {
    try {
      await rm(this.pathFor(key));
    } catch {
      // Already gone.
    }
  }

  async keys(prefix: string): Promise<string[]> {
    const dir = `${stateDir()}/${prefix.replace(/^\/+|\/+$/g, "")}`;
    try {
      const names = await readdir(dir);
      return names
        .filter((name) => name.endsWith(".json"))
        .map((name) => `${prefix.replace(/\/+$/, "")}/${name.slice(0, -".json".length)}`);
    } catch {
      return [];
    }
  }
}

class BlobStore implements StateStore {
  constructor(private readonly prefix: string) {}

  private pathFor(key: string): string {
    return `${this.prefix}/${key}.json`;
  }

  private async sdk() {
    // Imported lazily: the local backend must never need the Vercel SDK.
    return import("@vercel/blob");
  }

  async read<T>(key: string): Promise<T | undefined> {
    const { get } = await this.sdk();
    // Private blobs are not publicly readable; OIDC (or the read-write token)
    // authenticates this request. `useCache: false` skips the CDN so a submission
    // written a millisecond ago is visible to the next function.
    const found = await get(this.pathFor(key), { access: "private", useCache: false });
    if (!found) return undefined;
    const text = await new Response(found.stream).text();
    try {
      return JSON.parse(text) as T;
    } catch {
      return undefined;
    }
  }

  async write(key: string, value: unknown): Promise<void> {
    const { put } = await this.sdk();
    await put(this.pathFor(key), JSON.stringify(value), {
      access: "private",
      contentType: "application/json",
      addRandomSuffix: false,
      allowOverwrite: true,
    });
  }

  async remove(key: string): Promise<void> {
    const { del } = await this.sdk();
    try {
      await del(this.pathFor(key));
    } catch {
      // Already gone.
    }
  }

  async keys(prefix: string): Promise<string[]> {
    const { list } = await this.sdk();
    const full = `${this.prefix}/${prefix.replace(/\/+$/, "")}/`;
    const found = await list({ prefix: full });
    return found.blobs
      .map((blob) => blob.pathname)
      .filter((pathname) => pathname.endsWith(".json"))
      .map((pathname) => pathname.slice(this.prefix.length + 1, -".json".length));
  }
}

let cached: StateStore | undefined;

export function blobConfigured(): boolean {
  return Boolean(env.BLOB_STORE_ID || env.BLOB_READ_WRITE_TOKEN);
}

export function getStateStore(): StateStore {
  if (cached) return cached;
  cached = blobConfigured() ? new BlobStore(env.RP_STATE_PREFIX) : new FileStore();
  return cached;
}

/** Test seam: forget the memoized backend after changing env vars. */
export function resetStateStoreForTests(): void {
  cached = undefined;
}

/** A key component safe for both a filesystem path and a blob pathname. */
export function keyPart(value: string): string {
  return encodeURIComponent(value).replace(/[^a-zA-Z0-9_.%-]/g, "_");
}
