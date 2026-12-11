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

const appDir = `${import.meta.dir}/..`;
const port = Bun.env.WEB_PORT ?? "3100";

// `--bun` runs Next on Bun, the same runtime the Vercel project uses.
const proc = Bun.spawn([process.execPath, "--bun", "x", "next", "start", "--port", port], {
  cwd: appDir,
  env: process.env,
  stdin: "inherit",
  stdout: "inherit",
  stderr: "inherit",
});

// Ctrl-C reaches the child through the shared terminal; mirror its exit code.
process.on("SIGINT", () => proc.kill("SIGINT"));
process.on("SIGTERM", () => proc.kill("SIGTERM"));
process.exit(await proc.exited);
