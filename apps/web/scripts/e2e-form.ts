#!/usr/bin/env bun
/**
 * End-to-end proof across both apps:
 *
 *   eve server (mock model) ──posts link──▶ transcript
 *   Playwright fills the real Next.js form 3×  ──POST──▶ /eve/v1/taste/submit
 *   eve resumes the hook, ranks, posts the shortlist ──▶ transcript
 *
 * Requirements: the web dev server on WEB_BASE_URL (default 3100).
 * Starts and stops its own eve server on a free port.
 *
 * Usage: bun apps/web/scripts/e2e-form.ts
 */
import { chromium } from "@playwright/test";

const WEB_BASE_URL = (Bun.env.WEB_BASE_URL ?? "http://localhost:3100").replace(/\/+$/, "");
// Bun has no `mkdir` API of its own; the shell's `mktemp -d` is the tidy way to
// get a unique temporary directory.
const stateDir = (await Bun.$`mktemp -d ${Bun.env.TMPDIR ?? "/tmp"}/rp-e2e-XXXXXX`.text()).trim();
const people = ["Aisha", "Dev", "Priya"] as const;

interface TranscriptLine {
  id: string;
  threadId: string;
  text: string;
  at: string;
}

interface SubmitPayload {
  answers?: { name: string; diets: string[]; cuisines: Record<string, string> };
}

/**
 * One verdict per card in deck order (see `CUISINES` in the web app):
 * sushi, mexican, thai, ethiopian, middle eastern, italian, indian, american.
 * Distinct enough to prove the deck actually reaches the ranker.
 */
const VERDICTS: Record<string, string[]> = {
  Aisha: ["fine", "fine", "fine", "love", "love", "fine", "fine", "fine"],
  Dev: ["nope", "love", "fine", "fine", "fine", "fine", "fine", "fine"],
  Priya: ["love", "fine", "fine", "fine", "fine", "fine", "fine", "fine"],
};

const DIETS: Record<string, string[]> = {
  Aisha: ["halal"],
  Dev: ["vegetarian", "gluten-free"],
  Priya: ["pescatarian"],
};

function log(step: string, detail?: unknown): void {
  console.log(`\n▸ ${step}${detail ? `\n  ${String(detail).replace(/\n/g, "\n  ")}` : ""}`);
}

function fail(message: string): never {
  console.error(`\n✗ ${message}`);
  process.exit(1);
}

/** A bind on the exact port is the only honest "is it free" check. */
function isPortFree(port: number): boolean {
  try {
    const probe = Bun.serve({ hostname: "0.0.0.0", port, fetch: () => new Response(null) });
    probe.stop(true);
    return true;
  } catch {
    return false;
  }
}

// The web form's submit target comes from the web app's AGENT_BASE_URL, so the
// agent has to listen where the page points rather than on a random port.
const port = Number(Bun.env.E2E_AGENT_PORT ?? 2000);
if (!isPortFree(port)) {
  fail(
    `port ${port} is busy. The web app is configured to POST to AGENT_BASE_URL ` +
      `(default http://127.0.0.1:2000), so this script needs that exact port free.`,
  );
}
const agentBaseUrl = `http://127.0.0.1:${port}`;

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

// Run eve's CLI with Bun itself (not the .bin shell shim, whose node shebang would
// put it on Node): `eve start` spawns the built server with process.execPath, so
// the server only gets the Bun global if this process is Bun.
const child = Bun.spawn([process.execPath, "./node_modules/eve/bin/eve.js", "start"], {
  // The eve app lives in apps/agent; this script lives in apps/web/scripts.
  cwd: `${import.meta.dir}/../../agent`,
  env: {
    ...process.env,
    PORT: String(port),
    RP_STATE_DIR: stateDir,
    // Isolated workflow world: a stranded run from an earlier killed proof would
    // otherwise replay into this run's transcript.
    WORKFLOW_LOCAL_DATA_DIR: `${stateDir}/workflow-data`,
    EVE_MOCK_AUTHORED_MODELS: "1",
    RP_POC_ALLOW_ANONYMOUS: "1",
    TASTE_FORM_BASE_URL: WEB_BASE_URL,
  },
  stdin: "ignore",
  stdout: "pipe",
  stderr: "pipe",
});
const logs: string[] = [];
void collect(child.stdout as ReadableStream<Uint8Array>, logs);
void collect(child.stderr as ReadableStream<Uint8Array>, logs);

async function readTranscript(): Promise<TranscriptLine[]> {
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

async function waitFor<T>(predicate: () => T | Promise<T | undefined>, timeoutMs: number, label: string): Promise<T> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const value = await predicate();
    if (value) return value;
    await Bun.sleep(300);
  }
  return fail(`timed out waiting for ${label}\n${logs.join("")}`);
}

try {
  await waitFor(() => (logs.join("").includes("server listening") ? true : undefined), 90_000, "eve server");
  log("eve agent up", agentBaseUrl);

  const session = (await fetch(`${agentBaseUrl}/eve/v1/session`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      message: 'start_taste_round with expected to "3" and deadlineMinutes to "9"',
    }),
  }).then((r) => r.json())) as { sessionId: string };
  log("agent session created", session.sessionId);

  const linkLine = await waitFor(
    async () => (await readTranscript()).find((line) => line.text.includes("/f/")),
    60_000,
    "form link in transcript",
  );
  const formPath = /(http:\/\/\S+\/f\/\S+)/.exec(linkLine.text)?.[1];
  if (!formPath) fail(`no form URL in: ${linkLine.text}`);
  log("bot posted the link into the group", formPath);

  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  // Capture each POST so the proof can assert the three people really sent three
  // different answer sets, not the same one three times.
  const payloads: SubmitPayload[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/taste/submit")) {
      payloads.push(JSON.parse(request.postData() ?? "{}") as SubmitPayload);
    }
  });

  for (const [index, name] of people.entries()) {
    await page.goto(formPath, { waitUntil: "networkidle" });
    await page.getByTestId(`name-${name.toLowerCase()}`).click();
    for (const diet of DIETS[name]) {
      await page.getByTestId(`diet-${diet}`).click();
    }

    await page.getByTestId("next").click();
    await page.waitForTimeout(300);
    // Walk the deck in order, tapping the verdict this person would give.
    for (const verdict of VERDICTS[name]) {
      await page.getByTestId(`verdict-${verdict}`).click();
      await page.waitForTimeout(110);
    }
    await page.getByTestId("next").click();
    await page.waitForTimeout(250);
    await page.getByTestId("vibe-lively").click();
    await page.getByTestId("submit").click();

    await page.getByTestId("submitted").waitFor({ timeout: 20_000 });
    const text = await page.getByTestId("submitted").innerText();
    log(`form submitted by ${name} (#${index + 1})`, text.replace(/\n/g, " "));
  }

  await browser.close();

  if (payloads.length !== people.length) {
    fail(`expected ${people.length} submissions, captured ${payloads.length}`);
  }
  const signature = (payload: SubmitPayload): string =>
    JSON.stringify({
      name: payload.answers?.name,
      diets: [...(payload.answers?.diets ?? [])].sort(),
      cuisines: payload.answers?.cuisines ?? {},
    });
  const signatures = new Set(payloads.map(signature));
  if (signatures.size !== people.length) {
    fail(`the three submissions were not distinct:\n${payloads.map(signature).join("\n")}`);
  }
  log(
    "three distinct answer sets reached the agent",
    payloads
      .map(
        (p) =>
          `${p.answers?.name}: diets=[${(p.answers?.diets ?? []).join(",")}] love=[${Object.entries(
            p.answers?.cuisines ?? {},
          )
            .filter(([, v]) => v === "love")
            .map(([k]) => k)
            .join(",")}]`,
      )
      .join("\n"),
  );

  const shortlist = await waitFor(
    async () => (await readTranscript()).find((line) => line.text.includes("shortlist")),
    90_000,
    "ranked shortlist",
  );
  log("bot posted the ranked shortlist", shortlist.text);

  // The "why" lines are the product; prove they came from the ranker, not the model.
  if (!shortlist.text.includes("verified") && !shortlist.text.includes("stretch")) {
    fail(`the shortlist carries no per-person evidence:\n${shortlist.text}`);
  }

  console.log("\n✓ pass — form → resume → rank → post");
} finally {
  child.kill("SIGKILL");
  await Promise.race([child.exited, Bun.sleep(10_000)]);
  await freePort(port).catch(() => {
    /* the form proof is about the round, not the teardown */
  });
}
