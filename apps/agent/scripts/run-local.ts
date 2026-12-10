#!/usr/bin/env bun
/**
 * Launch the built eve agent with local credentials.
 *
 * Values live in .env.local (gitignored); varlock resolves and validates them
 * against .env.schema on the way in. Nothing here prints them.
 *
 * Usage: bun apps/agent/scripts/run-local.ts
 */
import { join } from "node:path";

const appDir = join(import.meta.dir, "..");

if (!(await Bun.file(join(appDir, ".env.local")).exists())) {
  console.error("missing .env.local — copy .env.example and fill it in (names/types: .env.schema)");
  process.exit(1);
}

const proc = Bun.spawn(
  ["pnpm", "exec", "varlock", "run", "--", "eve", "start", "--host", "127.0.0.1", "--port", process.env.AGENT_PORT ?? "2000"],
  {
    cwd: appDir,
    env: process.env,
    stdio: ["inherit", "inherit", "inherit"],
  },
);

// Ctrl-C reaches the child through the shared terminal; mirror its exit code.
process.on("SIGINT", () => proc.kill("SIGINT"));
process.on("SIGTERM", () => proc.kill("SIGTERM"));
process.exit(await proc.exited);
