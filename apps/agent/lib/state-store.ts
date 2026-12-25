import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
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
 * Scope: one JSON document per key. `write` is last-writer-wins; use `update`
 * where two people can change the same document at once.
 */
export interface StateStore {
  read<T>(key: string): Promise<T | undefined>;
  write(key: string, value: unknown): Promise<void>;
  /**
   * Changes an existing document without losing anyone else's change. `change`
   * may run again on newer data, so it must not have side effects. Resolves to
   * the stored value, or undefined when there is no such document.
   */
  update<T>(key: string, change: (current: T) => T): Promise<T | undefined>;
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
  /** The last queued update per key. One process owns these files. */
  private readonly updates = new Map<string, Promise<unknown>>();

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
    // Swapped in whole, so a reader never sees half a document.
    const draft = `${path}.${randomUUID()}.tmp`;
    await writeFile(draft, JSON.stringify(value, null, 2));
    await rename(draft, path);
  }

  async update<T>(key: string, change: (current: T) => T): Promise<T | undefined> {
    const run = async (): Promise<T | undefined> => {
      const current = await this.read<T>(key);
      if (current === undefined) return undefined;
      const next = change(current);
      await this.write(key, next);
      return next;
    };
    const turn = (this.updates.get(key) ?? Promise.resolve()).then(run, run);
    this.updates.set(key, turn);
    try {
      return await turn;
    } finally {
      if (this.updates.get(key) === turn) this.updates.delete(key);
    }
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

const UPDATE_ATTEMPTS = 8;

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
    return (await this.load<T>(key))?.value;
  }

  private async load<T>(key: string): Promise<{ value: T; etag: string } | undefined> {
    const { get } = await this.sdk();
    // Private blobs are not publicly readable; OIDC (or the read-write token)
    // authenticates this request. `useCache: false` skips the CDN so a submission
    // written a millisecond ago is visible to the next function.
    const found = await get(this.pathFor(key), { access: "private", useCache: false });
    if (!found) return undefined;
    const text = await new Response(found.stream).text();
    try {
      // A compressed response carries a weak tag; a conditional write needs the strong one.
      return { value: JSON.parse(text) as T, etag: found.blob.etag.replace(/^W\//, "") };
    } catch {
      return undefined;
    }
  }

  async update<T>(key: string, change: (current: T) => T): Promise<T | undefined> {
    const { put, BlobPreconditionFailedError } = await this.sdk();
    for (let attempt = 1; ; attempt += 1) {
      const current = await this.load<T>(key);
      if (!current) return undefined;
      const next = change(current.value);
      try {
        await put(this.pathFor(key), JSON.stringify(next), {
          access: "private",
          contentType: "application/json",
          addRandomSuffix: false,
          allowOverwrite: true,
          ifMatch: current.etag,
        });
        return next;
      } catch (error) {
        // Someone else wrote first: take their version and apply the change again.
        if (!(error instanceof BlobPreconditionFailedError) || attempt === UPDATE_ATTEMPTS) throw error;
        await new Promise((resolve) => setTimeout(resolve, Math.random() * 100 * attempt));
      }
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
