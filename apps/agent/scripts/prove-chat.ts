#!/usr/bin/env bun
/**
 * Proves the group-chat path, not just the tool:
 *
 *   POST /eve/v1/console  (stand-in for the iMessage webhook)
 *     → chatSdkChannel mention → eve session → model picks start_taste_round
 *     → workflow posts the tap-only link into the thread
 *     → 3 submissions resume the hook
 *     → ranked tiers posted back into the same thread
 *
 * Uses eve's mock model (EVE_MOCK_AUTHORED_MODELS=1), which routes a message that
 * names the tool. No Sendblue account, no model key, no outbound message.
 *
 * Usage: bun apps/agent/scripts/prove-chat.ts
 */

interface TranscriptLine {
  id: string;
  threadId: string;
  text: string;
  at: string;
}

// Bun has no `mkdir` API of its own; the shell's `mktemp -d` is the tidy way to
// get a unique temporary directory.
const stateDir = (await Bun.$`mktemp -d ${Bun.env.TMPDIR ?? "/tmp"}/rp-chat-XXXXXX`.text()).trim();
// Unique per run. eve strands a chat address when its session is killed mid-turn
// and then refuses new messages there (documented behavior), so a fixed thread id
// would make a second run look broken.
const RUN_ID = crypto.randomUUID().slice(0, 6);
const THREAD = `console:imessage-grp-${RUN_ID}`;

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

const port = pickFreePort(2700);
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
    TASTE_FORM_BASE_URL: "http://localhost:3100",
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
    await Bun.sleep(250);
  }
  return fail(`timed out waiting for ${label}\n${logs.join("")}`);
}

/** Same as waitFor, but returns undefined instead of exiting, for retry loops. */
async function tryWaitFor<T>(predicate: () => Promise<T | undefined>, timeoutMs: number): Promise<T | undefined> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const value = await predicate();
    if (value) return value;
    await Bun.sleep(250);
  }
  return undefined;
}

const answers = [
  {
    name: "Aisha",
    diets: ["halal"],
    cuisines: { "middle eastern": "love" },
    budget: 2,
    vibes: ["cozy"],
  },
  {
    name: "Dev",
    diets: ["vegetarian", "gluten-free"],
    cuisines: { sushi: "nope", mexican: "love" },
    budget: 2,
    vibes: ["quick"],
  },
  {
    name: "Priya",
    diets: ["pescatarian"],
    cuisines: { sushi: "love", japanese: "love" },
    budget: 2,
    vibes: ["lively"],
  },
];

try {
  await waitFor(
    async () => (logs.join("").includes("server listening") ? true : undefined),
    90_000,
    "eve server",
  );
  log("eve agent up", `${base} · thread ${THREAD}`);

  // Warm-up: the very first workflow-tool call in a cold process pays for the
  // workflow bundle and the first router request. Prove the chat path on a
  // throwaway thread so the measured run is not dominated by cold start.
  const warm = await fetch(`${base}/eve/v1/console`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ threadId: "console:warmup", userName: "Aisha", text: "@restapronto hi" }),
  });
  if (!warm.ok) fail(`warm-up message rejected: ${warm.status}`);
  await waitFor(async () => ((await transcript()).length > 0 ? true : undefined), 120_000, "warm-up reply");
  log("warm-up reply received", "cold start paid");

  // Deliver the mention, retrying like a messaging provider's webhook would. The
  // first inbound message to a cold eve process is occasionally dropped before it
  // reaches the channel (seen across repeated local runs); a provider retries, so
  // the proof does too rather than pretending the first attempt always lands.
  let link: TranscriptLine | undefined;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    const inbound = (await fetch(`${base}/eve/v1/console`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        threadId: THREAD,
        userName: "Aisha",
        text: '@restapronto start_taste_round with expected to "3" and deadlineMinutes to "9"',
      }),
    }).then((r) => r.json())) as { ok?: boolean; [key: string]: unknown };
    if (!inbound.ok) fail(`the chat webhook rejected the message: ${JSON.stringify(inbound)}`);
    log(`inbound mention accepted (attempt ${attempt})`, JSON.stringify(inbound));

    link = await tryWaitFor(
      async () => (await transcript()).find((line) => line.text.includes("/f/")),
      30_000,
    );
    if (link) break;
    log("no reply yet", "retrying the mention the way a provider webhook would");
  }
  if (!link) fail("the workflow never posted a form link after 4 delivery attempts");
  if (!link.threadId.endsWith(RUN_ID)) {
    fail(`the link went to the wrong thread: ${link.threadId} (expected ${THREAD})`);
  }
  const groupId = /\/f\/([^?\s]+)/.exec(link.text)?.[1];
  log("bot posted the tap-only link into the group thread", `${link.threadId}\n${link.text}`);

  for (const [index, answer] of answers.entries()) {
    const response = await fetch(`${base}/eve/v1/taste/submit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ groupId, answers: answer }),
    });
    const body = (await response.json()) as { resumed?: boolean; [key: string]: unknown };
    if (!body.resumed) fail(`submission ${index + 1} did not resume: ${JSON.stringify(body)}`);
    log(`form tap ${index + 1}/3 from ${answer.name}`, JSON.stringify(body));
  }

  const shortlist = await waitFor(
    async () => (await transcript()).find((line) => line.text.includes("shortlist")),
    90_000,
    "ranked shortlist",
  );
  if (!shortlist.threadId.endsWith(RUN_ID)) {
    fail(`the shortlist went to the wrong thread: ${shortlist.threadId} (expected ${THREAD})`);
  }
  log("tiers posted back into the same group thread", shortlist.text);

  console.log("\n✓ pass — chat → tool → hook → rank → post");
} finally {
  child.kill("SIGKILL");
  await Promise.race([child.exited, Bun.sleep(10_000)]);
  await freePort(port).catch(() => {
    /* the chat proof is about the path, not the teardown */
  });
}
