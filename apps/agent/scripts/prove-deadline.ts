#!/usr/bin/env bun
/**
 * Proves the deadline path: the workflow waits on `sleep` and closes the round
 * itself when not everyone submits.
 *
 * Takes about 75 seconds (the workflow's minimum deadline is one minute).
 *
 * Usage: bun apps/agent/scripts/prove-deadline.ts
 */

interface TranscriptLine {
  id: string;
  threadId: string;
  text: string;
  at: string;
}

// Bun has no `mkdir` API of its own; the shell's `mktemp -d` is the tidy way to
// get a unique temporary directory.
const stateDir = (await Bun.$`mktemp -d ${Bun.env.TMPDIR ?? "/tmp"}/rp-deadline-XXXXXX`.text()).trim();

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

/** Pids holding `port`, so cleanup can prove the port really is free again. */
async function listenersOn(port: number): Promise<number[]> {
  // `-sTCP:LISTEN` matters: without it lsof also matches clients, i.e. this script.
  const { stdout } = await Bun.$`lsof -ti tcp:${port} -sTCP:LISTEN`.nothrow().quiet();
  return stdout
    .toString()
    .split("\n")
    .map((line) => Number(line.trim()))
    .filter((pid) => Number.isInteger(pid) && pid > 0);
}

/**
 * Waits until nothing listens on `port`, killing whoever does.
 *
 * `eve start` runs the server as its own child, and Bun.spawn has no
 * process-group option, so killing the wrapper alone can leave the listener
 * holding the port. This is the equivalent of the old `kill(-pid)`.
 */
async function freePort(port: number, timeoutMs = 15_000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (isPortFree(port)) return;
    for (const pid of await listenersOn(port)) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        /* already gone */
      }
    }
    await Bun.sleep(200);
  }
  throw new Error(`port ${port} was still in use after ${timeoutMs}ms`);
}

/** Drains a subprocess pipe into `logs`; an unread pipe would eventually block it. */
async function collect(stream: ReadableStream<Uint8Array>, logs: string[]): Promise<void> {
  const decoder = new TextDecoder();
  for await (const chunk of stream) logs.push(decoder.decode(chunk, { stream: true }));
}

const port = pickFreePort(2500);
const base = `http://127.0.0.1:${port}`;

// Run eve's CLI with Bun itself (not the .bin shell shim, whose node shebang would
// put it on Node): `eve start` spawns the built server with process.execPath, so
// the server only gets the Bun global if this process is Bun.
const child = Bun.spawn([process.execPath, "./node_modules/eve/bin/eve.js", "start"], {
  cwd: `${import.meta.dir}/..`,
  env: {
    ...process.env,
    PORT: String(port),
    RP_STATE_DIR: stateDir,
    // Isolated workflow world: a run killed mid-flight is stranded forever, and
    // a shared world would replay those leftovers into this run's transcript.
    WORKFLOW_LOCAL_DATA_DIR: `${stateDir}/workflow-data`,
    EVE_MOCK_AUTHORED_MODELS: "1",
    RP_POC_ALLOW_ANONYMOUS: "1",
    // Same reason as prove-quiet: fixture restaurants and straight-line travel,
    // so the proof measures the deadline, not the network.
    RP_LIVE_DATA: "0",
  },
  stdin: "ignore",
  stdout: "pipe",
  stderr: "pipe",
});
const logs: string[] = [];
void collect(child.stdout as ReadableStream<Uint8Array>, logs);
void collect(child.stderr as ReadableStream<Uint8Array>, logs);

async function transcript(): Promise<TranscriptLine[]> {
  const file = Bun.file(`${stateDir}/transcript.jsonl`);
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
    async () => (await transcript()).find((line) => line.text.includes("times up with")),
    120_000,
    "deadline close",
  );
  log(`workflow closed itself after ${Math.round((Date.now() - started) / 1000)}s`, closed.text);
  console.log("\n✓ pass — deadline path");
} finally {
  child.kill("SIGKILL");
  await Promise.race([child.exited, Bun.sleep(10_000)]);
  await freePort(port).catch(() => {
    /* the deadline proof is about the workflow, not the teardown */
  });
}
