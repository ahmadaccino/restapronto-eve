#!/usr/bin/env bun
/**
 * Launch the built Next.js app on :3100.
 *
 * The web app's env comes from varlock (see `apps/web/.env.schema`), which the
 * Next.js integration loads from the app directory — `next start` picks up
 * `.env.local` on its own, so nothing is sourced here.
 *
 * Usage: bun apps/web/scripts/run-local.ts
 */
import { join } from "node:path";

const appDir = join(import.meta.dir, "..");
const port = process.env.WEB_PORT ?? "3100";

const proc = Bun.spawn(["pnpm", "exec", "next", "start", "--port", port], {
  cwd: appDir,
  env: process.env,
  stdio: ["inherit", "inherit", "inherit"],
});

// Ctrl-C reaches the child through the shared terminal; mirror its exit code.
process.on("SIGINT", () => proc.kill("SIGINT"));
process.on("SIGTERM", () => proc.kill("SIGTERM"));
process.exit(await proc.exited);
