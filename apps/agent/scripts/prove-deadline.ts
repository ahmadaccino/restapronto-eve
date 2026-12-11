#!/usr/bin/env bun
/**
 * Proves the deadline path: the workflow waits on `sleep` and closes the round
 * itself when not everyone submits.
 *
 * Takes about 75 seconds (the workflow's minimum deadline is one minute).
 *
 * Usage: bun apps/agent/scripts/prove-deadline.ts
 */
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

interface TranscriptLine {
  id: string;
  threadId: string;
  text: string;
  at: string;
}

const stateDir = mkdtempSync(join(tmpdir(), "rp-deadline-"));

function log(step: string, detail?: unknown): void {
  console.log(`\n▸ ${step}${detail ? `\n  ${String(detail).replace(/\n/g, "\n  ")}` : ""}`);
}

function fail(message: string): never {
  console.error(`\n✗ ${message}`);
  process.exit(1);
}

/** A bind on the port is the honest check; Bun.serve throws when it is taken. */
function isPortFree(port: number): boolean {
  try {
    const probe = Bun.serve({ hostname: "0.0.0.0", port, fetch: () => new Response(null) });
    probe.stop(true);
    return true;
  } catch {
    return false;
  }
}

function pickFreePort(start: number): number {
  for (let port = start; port < start + 60; port += 1) {
    if (isPortFree(port)) return port;
  }
  throw new Error("no free port");
}

const port = pickFreePort(2500);
const base = `http://127.0.0.1:${port}`;

// `eve start` spawns the server as a child, so the wrapper must own a process
// group (detached) for the cleanup kill to reach the listener. Bun.spawn has no
// process-group option, and node:child_process' spawn runs fine under Bun.
const child = spawn("./node_modules/.bin/eve", ["start"], {
  cwd: join(import.meta.dir, ".."),
  env: {
    ...process.env,
    PORT: String(port),
    RP_STATE_DIR: stateDir,
    // Isolated workflow world: a run killed mid-flight is stranded forever, and
    // a shared world would replay those leftovers into this run's transcript.
    WORKFLOW_LOCAL_DATA_DIR: join(stateDir, "workflow-data"),
    EVE_MOCK_AUTHORED_MODELS: "1",
    RP_POC_ALLOW_ANONYMOUS: "1",
  },
  stdio: ["ignore", "pipe", "pipe"],
  detached: true,
});
const logs: string[] = [];
child.stdout?.on("data", (chunk) => logs.push(String(chunk)));
child.stderr?.on("data", (chunk) => logs.push(String(chunk)));

async function transcript(): Promise<TranscriptLine[]> {
  const file = Bun.file(join(stateDir, "transcript.jsonl"));
  if (!(await file.exists())) return [];
  const byId = new Map<string, TranscriptLine>();
  for (const line of (await file.text()).split("\n")) {
    if (!line.trim()) continue;
    try {
      const parsed = JSON.parse(line) as TranscriptLine;
      byId.set(parsed.id, parsed);
    } catch {
      /* torn line */
    }
  }
  return [...byId.values()].sort((a, b) => a.at.localeCompare(b.at));
}

async function waitFor<T>(predicate: () => Promise<T | undefined>, timeoutMs: number, label: string): Promise<T> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const value = await predicate();
    if (value) return value;
    await Bun.sleep(300);
  }
  return fail(`timed out waiting for ${label}\n${logs.join("")}`);
}

try {
  await waitFor(
    async () => (logs.join("").includes("server listening") ? true : undefined),
    90_000,
    "eve server",
  );
  log("eve agent up", base);

  await fetch(`${base}/eve/v1/session`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      message: 'start_taste_round with expected to "3" and deadlineMinutes to "1"',
    }),
  });
  const linkLine = await waitFor(
    async () => (await transcript()).find((line) => line.text.includes("/f/")),
    60_000,
    "form link",
  );
  const groupId = /\/f\/([^?\s]+)/.exec(linkLine.text)?.[1];
  log("round opened with a 1 minute deadline", `groupId=${groupId}`);

  // Only one of three people taps the form.
  const response = await fetch(`${base}/eve/v1/taste/submit`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      groupId,
      answers: {
        name: "Dev",
        diets: ["vegetarian"],
        cuisines: { mexican: "love" },
        budget: 2,
        vibes: ["quick"],
      },
    }),
  });
  log("one submission, two missing", JSON.stringify(await response.json()));

  const started = Date.now();
  const closed = await waitFor(
    async () => (await transcript()).find((line) => line.text.includes("Time's up")),
    120_000,
    "deadline close",
  );
  log(`workflow closed itself after ${Math.round((Date.now() - started) / 1000)}s`, closed.text);
  console.log("\n✓ pass — deadline path");
} finally {
  try {
    process.kill(-child.pid!, "SIGKILL");
  } catch {
    /* gone */
  }
}
