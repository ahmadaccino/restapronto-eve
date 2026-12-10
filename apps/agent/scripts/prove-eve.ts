#!/usr/bin/env bun
/**
 * Proves the eve wiring locally, against a real eve server, with no model key and
 * no provider credentials.
 *
 * What it does:
 *   1. starts `eve start` (the SDK's local workflow world, runs persisted to disk),
 *   2. creates a session whose message names the `start_taste_round` tool,
 *   3. reads the link the workflow posted,
 *   4. POSTs two of three form submissions to `/eve/v1/taste/submit`,
 *   5. kills the server,
 *   6. starts a new server process on the same state directory,
 *   7. POSTs the third submission, which must resume the hook and finish the run,
 *   8. asserts the transcript contains the ranked shortlist.
 *
 * Usage: bun apps/agent/scripts/prove-eve.ts [--keep-artifacts]
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

interface TranscriptLine {
  id: string;
  threadId: string;
  text: string;
  at: string;
}

interface Submission {
  name: string;
  diets: string[];
  cuisines: Record<string, string>;
  budget: number;
  vibes: string[];
}

interface ServerHandle {
  child: ChildProcess;
  logs: string[];
}

const BASE_PORT = Number(process.env.PROVE_PORT ?? 2311);
const stateDir = mkdtempSync(join(tmpdir(), "rp-prove-"));
let PORT = BASE_PORT;
let BASE = `http://127.0.0.1:${PORT}`;
const submissions: Submission[] = [
  {
    name: "Aisha",
    diets: ["halal"],
    cuisines: { "middle eastern": "love", ethiopian: "love", turkish: "fine" },
    budget: 2,
    vibes: ["cozy", "group-friendly"],
  },
  {
    name: "Dev",
    diets: ["vegetarian", "gluten-free"],
    cuisines: { mexican: "love", thai: "fine", sushi: "nope" },
    budget: 2,
    vibes: ["quick"],
  },
  {
    name: "Priya",
    diets: ["pescatarian"],
    cuisines: { sushi: "love", japanese: "love", italian: "fine" },
    budget: 2,
    vibes: ["lively"],
  },
];

const steps: { step: string; detail: string }[] = [];

function log(step: string, detail: string): void {
  steps.push({ step, detail });
  console.log(`\n▸ ${step}\n  ${detail.replace(/\n/g, "\n  ")}`);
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

/** Picks a free port, starting at `start`, so a leftover listener cannot poison the run. */
function pickFreePortFrom(start: number): number {
  for (let port = start; port < start + 50; port += 1) {
    if (isPortFree(port)) return port;
  }
  throw new Error("no free port found");
}

function startServer(): ServerHandle {
  // `eve start` spawns the server as a child, so the wrapper must own a process
  // group (detached) for `stopServer` to reach the listener. Bun.spawn has no
  // process-group option, and node:child_process' spawn runs fine under Bun.
  const child = spawn("./node_modules/.bin/eve", ["start"], {
    cwd: join(import.meta.dir, ".."),
    env: {
      ...process.env,
      PORT: String(PORT),
      RP_STATE_DIR: stateDir,
      // Isolated workflow world: a run killed mid-flight is stranded forever, and
      // a shared world would replay those leftovers into this run's transcript.
      WORKFLOW_LOCAL_DATA_DIR: join(stateDir, "workflow-data"),
      EVE_MOCK_AUTHORED_MODELS: "1",
      RP_POC_ALLOW_ANONYMOUS: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
    // Own process group: `eve start` spawns the server as a child, so killing the
    // wrapper alone would leave the listener holding the port.
    detached: true,
  });
  const logs: string[] = [];
  child.stdout?.on("data", (chunk) => logs.push(String(chunk)));
  child.stderr?.on("data", (chunk) => logs.push(String(chunk)));
  return { child, logs };
}

async function stopServer(server: ServerHandle, signal: NodeJS.Signals = "SIGKILL"): Promise<void> {
  try {
    process.kill(-server.child.pid!, signal);
  } catch {
    /* already gone */
  }
  const started = Date.now();
  while (Date.now() - started < 15_000) {
    if (!server.child.pid || server.child.exitCode !== null || server.child.signalCode !== null) return;
    await Bun.sleep(200);
  }
}

async function waitForReady(logs: string[], timeoutMs = 90_000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (logs.join("").includes("server listening")) return;
    await Bun.sleep(250);
  }
  fail(`server did not become ready in ${timeoutMs}ms\n${logs.join("")}`);
}

async function readTranscript(): Promise<TranscriptLine[]> {
  const file = Bun.file(join(stateDir, "transcript.jsonl"));
  if (!(await file.exists())) return [];
  const byId = new Map<string, TranscriptLine>();
  for (const line of (await file.text()).split("\n")) {
    if (!line.trim()) continue;
    try {
      const parsed = JSON.parse(line) as TranscriptLine;
      byId.set(parsed.id, parsed);
    } catch {
      /* torn final line */
    }
  }
  return [...byId.values()].sort((a, b) => a.at.localeCompare(b.at));
}

async function waitForTranscript(count: number, timeoutMs = 60_000): Promise<TranscriptLine[]> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const lines = await readTranscript();
    if (lines.length >= count) return lines;
    await Bun.sleep(300);
  }
  return readTranscript();
}

async function submit(
  groupId: string | undefined,
  answers: Submission,
): Promise<{ status: number; body: { resumed?: boolean; [key: string]: unknown } }> {
  const response = await fetch(`${BASE}/eve/v1/taste/submit`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ groupId, answers }),
  });
  const body = (await response.json()) as { resumed?: boolean; [key: string]: unknown };
  return { status: response.status, body };
}

PORT = pickFreePortFrom(BASE_PORT);
BASE = `http://127.0.0.1:${PORT}`;

let server = startServer();
try {
  await waitForReady(server.logs);
  log("eve start (process 1)", `listening on ${BASE} · state ${stateDir}`);

  const created = (await fetch(`${BASE}/eve/v1/session`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      message: 'start_taste_round with expected to "3" and deadlineMinutes to "9"',
    }),
  }).then((response) => response.json())) as { sessionId?: string };
  if (!created.sessionId) fail(`session not created: ${JSON.stringify(created)}`);
  log("session created", `sessionId=${created.sessionId}`);

  const lines = await waitForTranscript(1);
  const linkLine = lines.find((line) => line.text.includes("/f/"));
  if (!linkLine) fail(`the workflow never posted a form link\n${server.logs.join("")}`);
  const groupId = /\/f\/([^?\s]+)/.exec(linkLine.text)?.[1];
  if (!groupId) fail(`no group id in the form link: ${linkLine.text}`);
  log("workflow posted the form link", `${linkLine.text}\ngroupId=${groupId}`);

  const first = await submit(groupId, submissions[0]);
  const second = await submit(groupId, submissions[1]);
  log(
    "two submissions while process 1 is alive",
    `#1 ${JSON.stringify(first.body)}\n#2 ${JSON.stringify(second.body)}`,
  );
  if (!first.body.resumed || !second.body.resumed) fail("a submission did not reach the hook");

  await Bun.sleep(500);
  const afterTwo = await readTranscript();
  if (afterTwo.some((line) => line.text.includes("shortlist"))) {
    fail("the workflow finished before the deadline with only 2 of 3 submissions");
  }
  log("still waiting", `${afterTwo.length} transcript line(s), no shortlist yet`);

  await stopServer(server);
  if (server.child.exitCode === null && server.child.signalCode === null) {
    fail("process 1 did not actually stop; the restart would prove nothing");
  }
  await Bun.sleep(1_500);
  log(
    "killed process 1 with SIGKILL",
    `exitCode=${server.child.exitCode} signal=${server.child.signalCode} · hook still pending`,
  );

  server = startServer();
  await waitForReady(server.logs);
  const processTwoStartedAt = new Date().toISOString();
  log("eve start (process 2)", `fresh process, same state directory, started ${processTwoStartedAt}`);

  const third = await submit(groupId, submissions[2]);
  log("third submission after restart", JSON.stringify(third.body));
  if (!third.body.resumed) fail(`the hook did not survive the restart: ${JSON.stringify(third.body)}`);

  const finalLines = await waitForTranscript(2, 90_000);
  const shortlist = finalLines.find((line) => line.text.includes("shortlist"));
  if (!shortlist) fail(`no shortlist was posted after the restart\n${server.logs.join("")}`);
  // The only process alive when the shortlist appeared is process 2.
  if (shortlist.at <= processTwoStartedAt) {
    fail(`the shortlist predates process 2 (${shortlist.at} <= ${processTwoStartedAt})`);
  }
  if (!server.logs.join("").includes("shortlist")) {
    fail("process 2 never posted the shortlist; process 1 may still have been alive");
  }
  log("workflow resumed and posted results after restart", shortlist.text);

  // The file store writes one document per key: rounds/<groupId>.json.
  const ranked = await Bun.file(join(stateDir, "rounds", `${groupId}.json`)).text();
  console.log(`\n✓ pass — ${steps.length} checkpoints`);
  if (process.argv.includes("--keep-artifacts")) {
    console.log(`  state kept at ${stateDir}`);
    console.log(`  rounds/${groupId}.json: ${ranked.length} bytes`);
  }
} finally {
  await stopServer(server);
}
