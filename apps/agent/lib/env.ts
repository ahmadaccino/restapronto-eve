import { ENV } from "varlock/env";

/**
 * The agent's env, declared and validated by `apps/agent/.env.schema`.
 *
 * Varlock's typed `ENV` object only exists once its runtime has resolved the
 * schema. That happens when the process is started through `varlock run`
 * (`bun run dev`, `bun run start`, `bun run env:check`) or another varlock integration.
 * A Vercel function boots straight from the platform environment with no
 * varlock CLI to resolve against, so production falls back to `process.env`:
 * same values, same defaults, no behavior change.
 *
 * Read config through this module instead of `process.env`, so every var has one
 * typed accessor and one place that knows its default. The defaults mirror
 * `.env.schema`, which stays the source of truth for types and validation.
 */
const varlockRuntime = Boolean(process.env.__VARLOCK_ENV);

function pick<T>(fromVarlock: () => T, fromProcessEnv: () => T): T {
  return varlockRuntime ? fromVarlock() : fromProcessEnv();
}

export const env = {
  // --- Chat model (OpenCode Go, then Gemini, then the AI Gateway) -----------

  get OPENCODE_API_KEY(): string | undefined {
    return pick(
      () => ENV.OPENCODE_API_KEY,
      () => process.env.OPENCODE_API_KEY,
    );
  },

  get OPENCODE_MODEL(): string {
    return pick(
      () => ENV.OPENCODE_MODEL ?? "deepseek-v4.1-flash",
      () => process.env.OPENCODE_MODEL ?? "deepseek-v4.1-flash",
    );
  },

  get OPENCODE_SESSION(): string {
    return pick(
      () => ENV.OPENCODE_SESSION ?? "restapronto-eve",
      () => process.env.OPENCODE_SESSION ?? "restapronto-eve",
    );
  },

  get OPENCODE_BASE_URL(): string {
    return pick(
      () => ENV.OPENCODE_BASE_URL ?? "https://opencode.ai/zen/go/v1",
      () => process.env.OPENCODE_BASE_URL ?? "https://opencode.ai/zen/go/v1",
    );
  },

  get GEMINI_API_KEY(): string | undefined {
    return pick(
      () => ENV.GEMINI_API_KEY,
      () => process.env.GEMINI_API_KEY,
    );
  },

  get GOOGLE_GENERATIVE_AI_API_KEY(): string | undefined {
    return pick(
      () => ENV.GOOGLE_GENERATIVE_AI_API_KEY,
      () => process.env.GOOGLE_GENERATIVE_AI_API_KEY,
    );
  },

  get GEMINI_MODEL(): string {
    return pick(
      () => ENV.GEMINI_MODEL ?? "gemini-3.5-flash-lite",
      () => process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite",
    );
  },

  get MODEL_CONTEXT_WINDOW(): number {
    return pick(
      () => ENV.MODEL_CONTEXT_WINDOW ?? 128_000,
      () => Number(process.env.MODEL_CONTEXT_WINDOW ?? 128_000),
    );
  },

  // --- Live data ------------------------------------------------------------

  get FIRECRAWL_API_KEY(): string | undefined {
    return pick(
      () => ENV.FIRECRAWL_API_KEY,
      () => process.env.FIRECRAWL_API_KEY,
    );
  },

  get ORS_API_KEY(): string | undefined {
    return pick(
      () => ENV.ORS_API_KEY,
      () => process.env.ORS_API_KEY,
    );
  },

  get RP_LIVE_DATA(): boolean {
    return pick(
      () => ENV.RP_LIVE_DATA ?? true,
      () => (process.env.RP_LIVE_DATA ?? "1") !== "0",
    );
  },

  get RP_MENU_LIMIT(): number {
    return pick(
      () => ENV.RP_MENU_LIMIT ?? 12,
      () => Number(process.env.RP_MENU_LIMIT ?? 12),
    );
  },

  get RP_MAX_CANDIDATES(): number {
    return pick(
      () => ENV.RP_MAX_CANDIDATES ?? 40,
      () => Number(process.env.RP_MAX_CANDIDATES ?? 40),
    );
  },

  // --- State (local directory or Vercel Blob) -------------------------------

  get RP_STATE_DIR(): string | undefined {
    return pick(
      () => ENV.RP_STATE_DIR,
      () => process.env.RP_STATE_DIR,
    );
  },

  get RP_STATE_PREFIX(): string {
    return pick(
      () => ENV.RP_STATE_PREFIX ?? "rp-state",
      () => process.env.RP_STATE_PREFIX ?? "rp-state",
    );
  },

  get BLOB_STORE_ID(): string | undefined {
    return pick(
      () => ENV.BLOB_STORE_ID,
      () => process.env.BLOB_STORE_ID,
    );
  },

  get BLOB_READ_WRITE_TOKEN(): string | undefined {
    return pick(
      () => ENV.BLOB_READ_WRITE_TOKEN,
      () => process.env.BLOB_READ_WRITE_TOKEN,
    );
  },

  // --- Messaging ------------------------------------------------------------

  get SENDBLUE_API_KEY(): string | undefined {
    return pick(
      () => ENV.SENDBLUE_API_KEY,
      () => process.env.SENDBLUE_API_KEY,
    );
  },

  get SENDBLUE_API_SECRET(): string | undefined {
    return pick(
      () => ENV.SENDBLUE_API_SECRET,
      () => process.env.SENDBLUE_API_SECRET,
    );
  },

  get SENDBLUE_FROM_NUMBER(): string | undefined {
    return pick(
      () => ENV.SENDBLUE_FROM_NUMBER,
      () => process.env.SENDBLUE_FROM_NUMBER,
    );
  },

  get SENDBLUE_WEBHOOK_SECRET(): string | undefined {
    return pick(
      () => ENV.SENDBLUE_WEBHOOK_SECRET,
      () => process.env.SENDBLUE_WEBHOOK_SECRET,
    );
  },

  get LINQ_API_KEY(): string | undefined {
    return pick(
      () => ENV.LINQ_API_KEY,
      () => process.env.LINQ_API_KEY,
    );
  },

  get LINQ_ADAPTER_PACKAGE(): string | undefined {
    return pick(
      () => ENV.LINQ_ADAPTER_PACKAGE,
      () => process.env.LINQ_ADAPTER_PACKAGE,
    );
  },

  get LINQ_PHONE_NUMBER(): string | undefined {
    return pick(
      () => ENV.LINQ_PHONE_NUMBER,
      () => process.env.LINQ_PHONE_NUMBER,
    );
  },

  // --- Links and local proof ------------------------------------------------

  get TASTE_FORM_BASE_URL(): string | undefined {
    return pick(
      () => ENV.TASTE_FORM_BASE_URL,
      () => process.env.TASTE_FORM_BASE_URL,
    );
  },

  get TASTE_FORM_ORIGIN(): string | undefined {
    return pick(
      () => ENV.TASTE_FORM_ORIGIN,
      () => process.env.TASTE_FORM_ORIGIN,
    );
  },

  get RP_POC_ALLOW_ANONYMOUS(): boolean {
    return pick(
      () => ENV.RP_POC_ALLOW_ANONYMOUS ?? false,
      () => process.env.RP_POC_ALLOW_ANONYMOUS === "1",
    );
  },
};
