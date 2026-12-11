#!/usr/bin/env bun
/**
 * Proves the bot stays quiet: it speaks only when it is spoken to.
 *
 * Two rounds against a real eve server with the mock model:
 *
 *   1. nobody taps the form. At the deadline the round closes and the transcript
 *      must still hold only the opener: no "nobody tapped" note, and no trailing
 *      model reply after the tool returns.
 *   2. one person taps (`expected` is 1, so the round closes at once). The
 *      transcript must end at the shortlist; the mock model would otherwise
 *      write `Used start_taste_round for ...` after the tool result, which is the
 *      exact trailing message the product owner objected to.
 *
 * Takes about two minutes, mostly the first round's one minute deadline.
 *
 * Usage: bun apps/agent/scripts/prove-quiet.ts
 */

interface TranscriptLine {
  id: string;
  threadId: string;
  text: string;
  at: string;
}

const stateDir = (await Bun.$`mktemp -d ${Bun.env.TMPDIR ?? "/tmp"}/rp-quiet-XXXXXX`.text()).trim();

function log(step: string, detail?: unknown): void {
  console.log(`\n▸ ${step}${detail ? `\n  ${String(detail).replace(/\n/g, "\n  ")}` : ""}`);
}

/** Thrown, not exited: `process.exit` would skip the teardown that frees the port. */
class ProofError extends Error {}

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

async function listenersOn(port: number): Promise<number[]> {
  const { stdout } = await Bun.$`lsof -ti tcp:${port} -sTCP:LISTEN`.nothrow().quiet();
  return stdout
    .toString()
    .split("\n")
    .map((line) => Number(line.trim()))
    .filter((pid) => Number.isInteger(pid) && pid > 0);
}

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

async function collect(stream: ReadableStream<Uint8Array>, logs: string[]): Promise<void> {
  const decoder = new TextDecoder();
  for await (const chunk of stream) logs.push(decoder.decode(chunk, { stream: true }));
}

const port = pickFreePort(2600);
const base = `http://127.0.0.1:${port}`;

const child = Bun.spawn([process.execPath, "./node_modules/eve/bin/eve.js", "start"], {
  cwd: `${import.meta.dir}/..`,
  env: {
    ...process.env,
    PORT: String(port),
    RP_STATE_DIR: stateDir,
    WORKFLOW_LOCAL_DATA_DIR: `${stateDir}/workflow-data`,
    EVE_MOCK_AUTHORED_MODELS: "1",
    RP_POC_ALLOW_ANONYMOUS: "1",
    // Offline ranking (fixture restaurants, straight-line travel). This proof is
    // about who speaks, not about live discovery, and it must not depend on a
    // network round trip finishing inside the test.
    RP_LIVE_DATA: "0",
    // The local workflow world queues its own continuations over HTTP. Point it
    // at this server, not the deployment URL in .env, or every queued step fails
    // with "Unable to connect".
    WORKFLOW_LOCAL_BASE_URL: `http://127.0.0.1:${port}`,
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

async function waitFor<T>(
  predicate: () => Promise<T | undefined>,
  timeoutMs: number,
  label: string,
): Promise<T> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const value = await predicate();
    if (value) return value;
    await Bun.sleep(300);
  }
  throw new ProofError(`timed out waiting for ${label}\n${logs.join("")}`);
}

/**
 * Starts a round on its own console thread.
 *
 * One thread per round on purpose: `/eve/v1/session` is keyed by caller, and
 * every anonymous caller shares one session, so a second round there would be a
 * message into the first round's session. The console adapter's webhook makes a
 * fresh session (and so a fresh group id) per thread.
 */
async function startRound(threadId: string, prompt: string): Promise<TranscriptLine> {
  const response = await fetch(`${base}/eve/v1/console`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ threadId, text: prompt, userName: "Ahmad" }),
  });
  if (!response.ok) {
    throw new ProofError(`console POST failed: ${response.status} ${await response.text()}`);
  }
  return waitFor(
    async () =>
      (await transcript()).find(
        (line) => line.threadId.includes(threadId) && line.text.includes("/f/"),
      ),
    90_000,
    `form link on ${threadId}`,
  );
}

let failure: Error | null = null;
try {
  await waitFor(
    async () => (logs.join("").includes("server listening") ? true : undefined),
    90_000,
    "eve server",
  );
  log("eve agent up", base);

  /* 1. Nobody taps: the round closes in silence. */
  const emptyOpener = await startRound(
    "quiet-empty",
    'start_taste_round with expected to "2" and deadlineMinutes to "1"',
  );
  log("empty round opened", emptyOpener.text);
  if (/https?:\/\/\S*\/r\//.test(emptyOpener.text)) {
    throw new ProofError("opener still carries the board link");
  }
  if (emptyOpener.text.length >= 300) {
    throw new ProofError(`opener is ${emptyOpener.text.length} characters`);
  }

  const emptyGroupId = /\/f\/([^?\s]+)/.exec(emptyOpener.text)?.[1];
  await Bun.sleep(75_000);

  const afterDeadline = await transcript();
  const emptyRound = afterDeadline.filter((line) => line.threadId === emptyOpener.threadId);
  log("after the 1 minute deadline", `${emptyRound.length} message(s) in the thread`);
  for (const line of emptyRound) console.log(`  · ${line.text.replace(/\n/g, " ⏎ ")}`);
  if (emptyRound.length !== 1) {
    throw new ProofError(`empty round posted ${emptyRound.length - 1} extra message(s); it must say nothing`);
  }

  /* 2. One tap closes the round at once: nothing follows the shortlist. */
  const completeOpener = await startRound(
    "quiet-complete",
    'start_taste_round with expected to "1" and deadlineMinutes to "2"',
  );
  const completeGroupId = /\/f\/([^?\s]+)/.exec(completeOpener.text)?.[1];
  log("quick round opened", completeOpener.text);

  const submit = await fetch(`${base}/eve/v1/taste/submit`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      groupId: completeGroupId,
      answers: {
        name: "Dev",
        diets: ["vegetarian"],
        cuisines: { mexican: "love" },
        budget: 2,
        vibes: ["quick"],
      },
    }),
  });
  const submitBody = (await submit.json()) as { ok?: boolean; count?: number };
  log("one submission", JSON.stringify(submitBody));

  const board = await waitFor(
    async () =>
      (await transcript()).find(
        (line) => line.threadId === completeOpener.threadId && line.text.includes("full board with the reasons"),
      ),
    120_000,
    "shortlist with the board link",
  );
  log("shortlist posted", board.text);

  // The model's trailing reply would land seconds after the workflow settles.
  await Bun.sleep(10_000);

  const quickRound = (await transcript()).filter((line) => line.threadId === completeOpener.threadId);
  log("quick round transcript", `${quickRound.length} message(s)`);
  for (const line of quickRound) console.log(`  · ${line.text.replace(/\n/g, " ⏎ ")}`);

  const boardIndex = quickRound.findIndex((line) => line.id === board.id);
  const trailing = quickRound.slice(boardIndex + 1);
  if (trailing.length > 0) {
    throw new ProofError(
      `the bot said ${trailing.length} thing(s) after the results: ${trailing.map((l) => l.text).join(" | ")}`,
    );
  }
  const chatter = quickRound.filter((line) => /^Used start_taste_round|round closed|nothing to rank/i.test(line.text));
  if (chatter.length > 0) {
    throw new ProofError(`the bot narrated the tool: ${chatter.map((line) => line.text).join(" | ")}`);
  }

  console.log("\n✓ pass — the bot only speaks when spoken to");
  console.log(`  empty round ${emptyGroupId ?? "?"}: opener only, then silence`);
  console.log(`  quick round ${completeGroupId ?? "?"}: opener, shortlist, nothing after`);
} catch (error) {
  failure = error instanceof Error ? error : new ProofError(String(error));
} finally {
  child.kill("SIGKILL");
  await Promise.race([child.exited, Bun.sleep(10_000)]);
  await freePort(port).catch(() => {
    /* the proof is about the transcript, not the teardown */
  });
}

if (failure) {
  console.error(`\n✗ ${failure.message}`);
  process.exit(1);
}
