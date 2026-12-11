#!/usr/bin/env bun
/**
 * Launch the built eve agent with local credentials.
 *
 * Values live in .env.local (gitignored); varlock resolves and validates them
 * against .env.schema on the way in. Nothing here prints them.
 *
 * Usage: bun apps/agent/scripts/run-local.ts
 */

const appDir = `${import.meta.dir}/..`;

if (!(await Bun.file(`${appDir}/.env.local`).exists())) {
  console.error("missing .env.local — copy .env.example and fill it in (names/types: .env.schema)");
  process.exit(1);
}

// `bun --bun x eve` keeps the agent on Bun: its lib code uses Bun.file / Bun.$,
// and the deployed app runs on the Vercel Bun runtime.
const proc = Bun.spawn(
  [
    process.execPath,
    "x",
    "varlock",
    "run",
    "--",
    process.execPath,
    "--bun",
    "x",
    "eve",
    "start",
    "--host",
    "127.0.0.1",
    "--port",
    Bun.env.AGENT_PORT ?? "2000",
  ],
  {
    cwd: appDir,
    env: process.env,
    stdin: "inherit",
    stdout: "inherit",
    stderr: "inherit",
  },
);

// Ctrl-C reaches the child through the shared terminal; mirror its exit code.
process.on("SIGINT", () => proc.kill("SIGINT"));
process.on("SIGTERM", () => proc.kill("SIGTERM"));
process.exit(await proc.exited);
