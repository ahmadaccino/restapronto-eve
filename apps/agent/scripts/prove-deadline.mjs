#!/usr/bin/env node
/**
 * Proves the deadline path: the workflow waits on `sleep` and closes the round
 * itself when not everyone submits.
 *
 * Takes about 75 seconds (the workflow's minimum deadline is one minute).
 *
 * Usage: node scripts/prove-deadline.mjs
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

const stateDir = mkdtempSync(join(tmpdir(), "rp-deadline-"));

function log(step, detail) {
  console.log(`\n▸ ${step}${detail ? `\n  ${detail.replace(/\n/g, "\n  ")}` : ""}`);
}
function fail(message) {
  console.error(`\n✗ ${message}`);
  process.exit(1);
}

async function pickFreePort(start) {
  for (let port = start; port < start + 60; port += 1) {
    const free = await new Promise((resolve) => {
      const server = createServer();
      server.once("error", () => resolve(false));
      server.once("listening", () => server.close(() => resolve(true)));
      server.listen(port, "0.0.0.0");
    });
    if (free) return port;
  }
  throw new Error("no free port");
}

const port = await pickFreePort(2500);
const base = `http://127.0.0.1:${port}`;

const child = spawn("./node_modules/.bin/eve", ["start"], {
  cwd: new URL("..", import.meta.url).pathname,
  env: {
    ...process.env,
    PORT: String(port),
    RP_STATE_DIR: stateDir,
    // Isolated workflow world: a run killed mid-flight is stranded forever, and
    // a shared world would replay those leftovers into this run's transcript.
    WORKFLOW_LOCAL_DATA_DIR: join(stateDir, 'workflow-data'),
    EVE_MOCK_AUTHORED_MODELS: "1",
    RP_POC_ALLOW_ANONYMOUS: "1",
  },
  stdio: ["ignore", "pipe", "pipe"],
  detached: true,
});
const logs = [];
child.stdout.on("data", (chunk) => logs.push(String(chunk)));
child.stderr.on("data", (chunk) => logs.push(String(chunk)));

function transcript() {
  const path = join(stateDir, "transcript.jsonl");
  if (!existsSync(path)) return [];
  const byId = new Map();
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const parsed = JSON.parse(line);
      byId.set(parsed.id, parsed);
    } catch {
      /* torn line */
    }
  }
  return [...byId.values()].sort((a, b) => a.at.localeCompare(b.at));
}

async function waitFor(predicate, timeoutMs, label) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const value = predicate();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  fail(`timed out waiting for ${label}\n${logs.join("")}`);
}

try {
  await waitFor(() => logs.join("").includes("server listening"), 90_000, "eve server");
  log("eve agent up", base);

  await fetch(`${base}/eve/v1/session`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      message: 'start_taste_round with expected to "3" and deadlineMinutes to "1"',
    }),
  });
  const linkLine = await waitFor(
    () => transcript().find((line) => line.text.includes("/f/")),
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
    () => transcript().find((line) => line.text.includes("Time's up")),
    120_000,
    "deadline close",
  );
  log(`workflow closed itself after ${Math.round((Date.now() - started) / 1000)}s`, closed.text);
  console.log("\n✓ pass — deadline path");
} finally {
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    /* gone */
  }
}
