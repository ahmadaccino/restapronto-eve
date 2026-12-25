# Restapronto

A group-dinner bot that lives in an iMessage group. Someone adds the number, the
group taps one link, and the bot posts **S/A/B tiers of real restaurants near the
group's fair midpoint, with a one-line reason per person**.

Built for the **eve Builder Challenge** (deadline Dec 11, 2026). Stack: eve 1.10.0
+ Vercel Chat SDK, Next.js 16, OpenStreetMap, Firecrawl, openrouteservice, Sendblue.

<p align="center">
  <img src="artifacts/00-landing-1440.png" alt="restapronto.com landing page" width="820" />
</p>

---

## What it actually does

1. **Someone adds the bot to the group** (or texts it directly). Sendblue sends no
   webhook when a bot is added to a group, so the intro fires on the group's first
   message. That is deliberate, not a workaround.
2. **The bot posts one link.** The message reads correctly with no link preview —
   Sendblue/iMessage shows "Tap to load preview" for numbers that are not in the
   reader's contacts, so the URL is on its own line and the headcount/deadline are
   plain text.
3. **Everyone taps the form** (`/f/<groupId>`): name, hard diet rules, cuisine
   loves/nopes, budget, where they are coming from (one geolocation tap or an area
   chip), and how far they will travel. No typing beyond a first name.
4. **The agent finds real restaurants** within the group's search radius, scrapes
   menus for the top candidates, verifies diets, routes everyone to every
   candidate, and ranks with a minimax fair midpoint.
5. **Tiers land in the chat and at `/r/<groupId>`**: S/A/B, a reason per person,
   plus the places that were ruled out and why.

<p align="center">
  <img src="artifacts/01-you-390.png" alt="form step 1" width="200" />
  <img src="artifacts/02-cuisine-390.png" alt="form step 2" width="200" />
  <img src="artifacts/04-where-390.png" alt="form step 4" width="200" />
  <img src="artifacts/05-board-390.png" alt="results board" width="200" />
</p>

---

## Architecture

```
 iMessage group / SMS            Next.js app (restapronto.com)
        │                        ┌──────────────────────────────┐
        │  inbound webhook       │ /            landing          │
        ▼                        │ /f/<groupId> tap-only form   │
 ┌──────────────────────┐        │ /r/<groupId> live board      │
 │ Sendblue (primary)   │        │ /eve/*  → rewrite to agent   │
 │ console (local proof)│        └──────────────┬───────────────┘
 │ Linq (stub seam)     │                       │ POST answers
 └──────────┬───────────┘                       │
            │ webhook /eve/v1/sendblue          │
            ▼                                   ▼
 ┌─────────────────────────────────────────────────────────────┐
 │ eve agent (apps/agent)                                       │
 │                                                              │
 │  chatSdkChannel ── onNewMention ──► eve session ──► model    │
 │        │                                  │                  │
 │        │                    start_taste_round (durable       │
 │        │                    workflow tool)                   │
 │        │                                  │                  │
 │        │        createHook(token) ──► post link ──► sleep    │
 │        │                                  │                  │
 │        │        POST /eve/v1/taste/submit ─┘                 │
 │        │        resumeHook(token, answers)                   │
 │        │                                  ▼                  │
 │        │                       rankGroup (step):             │
 │        │                         OSM discovery               │
 │        │                         Firecrawl menus             │
 │        │                         ORS travel times            │
 │        │                         ranker                       │
 │        │                                  │                  │
 │        └──────── tiers posted back to the same thread ◄──────┘
 └─────────────────────────────────────────────────────────────┘
```

| Path | What it is |
| --- | --- |
| `packages/ranker` | Ranking engine, live-data clients, CLI (`bun run rank`) |
| `apps/agent` | eve agent: chat channel, durable workflow tool, taste API |
| `apps/web` | Next.js landing, tap-only form, results board, `/chat` and shared `/chat/<id>` (unlinked and noindex for now) |
| `artifacts/` | Playwright screenshots at 390 and 1440 |
| `scripts/public-proxy.ts` | One public host for the local demo (`/eve/*` → agent, rest → web), on `Bun.serve` |

---

## Shared chats

A first message on `/chat` creates a stored chat and moves the page to
`/chat/<id>`. Anyone with that link sees the same messages, cards and map, and
can write after giving a name. The person who started it is asked for a name only
once someone else has written.

- `apps/agent/lib/chat-sessions.ts` keeps one JSON document per chat in the same
  state store as the rounds, so production needs no new variables. Writes are
  conditional and retried, so two people writing at once both land.
- Each participant holds a secret token in `localStorage`; the server stores only
  its hash.
- Browsers poll every 3 seconds with `?sinceVersion=`. An answer keeps running if
  the browser that asked goes away; Stop is sent through the session.
- The link is the only access control: whoever has it can read the chat.

---

## How eve durability is used

`start_taste_round` is a `defineWorkflowTool`, so the round survives things that
would kill a normal request handler:

- **The hook token is deterministic** (`rp-taste-<groupId>`), so the web form can
  resume the wait with nothing but the group id.
- **One submission = one `resumeHook`.** Answers are also written to the round
  store before resuming, so a late tap is counted even if the round already
  closed.
- **`Promise.race([collect(), sleep(deadline)])`** closes the round at the
  deadline with whoever showed up.
- **Every side effect is a `"use step"`** (file writes, HTTP posts, discovery).
  eve bundles the workflow body separately and rejects Node builtins there, so
  the body imports only pure helpers.
- **A restart does not lose the round.** `bun apps/agent/scripts/prove-eve.ts` SIGKILLs the
  process mid-wait, starts a new one against the same state directory, and asserts
  the third submission still produces the post.

---

## Live data (and what is honest about it)

| Signal | Source | Honesty |
| --- | --- | --- |
| Restaurants | OpenStreetMap: Overpass first, then the main OSM API `/api/0.6/map` tiled into ~0.9 km boxes | Real, current OSM places. The fallback exists because the public Overpass instance bans shared IPs ("permanently banned") and three mirrors had broken databases during this build. |
| Menus | Firecrawl v2 scrape of the top 12 candidates with a page | Diet tags only when the page states them, in an item tag or a section heading. Cached two weeks; 1 credit per page. |
| Travel times | openrouteservice matrix (`api.heigit.org`) | Real driving durations. Falls back to public OSRM, then to a labelled haversine estimate. |
| Ratings | **Not available for free** | The number is a labelled OSM *listing heuristic* (website, hours, menu link, Wikipedia). Every surface prints `est.` and the README says so. No fake stars. |
| Prices | Median dish price from the scraped menu | `~` in the UI when it is an estimate instead of a menu median. |

Diet rules are hard filters with a contradiction guard: a "gluten-free" tag on
"Bulgur Salad" is dropped, never added. A verified vegan dish also covers
vegetarian and pescatarian (the reverse never holds), because real menus almost
never print the word "pescatarian".

Halal is supported but frequently rejects everything: halal evidence is rare on
scraped menus, and the product would rather say "no verified halal dish" than
guess.

---

## Messaging providers

`apps/agent/lib/adapters.ts` builds the registry:

| Adapter | When | Status |
| --- | --- | --- |
| `sendblue` | `SENDBLUE_API_KEY`, `SENDBLUE_API_SECRET`, `SENDBLUE_FROM_NUMBER` | Primary. Webhook at `/eve/v1/sendblue`. |
| `console` | always | Local proof surface: prints to stdout, appends `transcript.jsonl`, driven by `POST /eve/v1/console`. Cannot send a real message. |
| `linq` | `LINQ_API_KEY` + `@linqapp/chat-sdk-adapter` installed | Stub seam, never exercised. Documented as the fallback; no account was created. |

The adapter name travels with the thread (`console:` / `sendblue:`), so a reply
always goes back where the message came from.

### Sendblue sandbox facts that shape the demo

- The free line is **+1 (929) 364-9402**.
- A contact must **text the bot first**. Until they do, Sendblue rejects links
  ("Carrier blocks links to a number that hasn't texted me back yet") and caps
  messages at 300 characters. The link message is written to fit under 300 and to
  read well as plain text, but the **first inbound text from the phone is
  mandatory** — see "What was not verified".
- There are no inbound tapbacks; voting is by tapping the form or replying with a
  number.

---

## The model

`apps/agent/agent/agent.ts` picks, in order:

1. **OpenCode Go** (`OPENCODE_API_KEY` + `x-opencode-session`) — an existing
   subscription, effectively free inside its allowance, and the model family this
   workspace already runs.
2. **Gemini** (`GEMINI_API_KEY`), model id from `GEMINI_MODEL` (default
   `gemini-3.5-flash-lite`; Google retires ids for new keys).
3. **Vercel AI Gateway** (`AI_GATEWAY_API_KEY`) for a deployment.

No mock model in the product path: eve's mock only routes a message that
literally names the tool, which would make a live demo look broken.

`defaultTools: false` — the bot has exactly one tool. eve's default sandbox tools
are not something a dinner bot should reach for, and this build has no sandbox
provider.

---

## Run it locally

```bash
bun install
bun run typecheck && bun run test

# credentials (never committed)
cp apps/agent/.env.example apps/agent/.env.local      # fill in
cp apps/web/.env.example apps/web/.env.local
bun run env:check                                     # validates both against .env.schema

bun run --filter web build
bun run --filter @rp/agent build

bun apps/agent/scripts/run-local.ts   # eve on :2000
bun apps/web/scripts/run-local.ts     # Next on :3100
bun scripts/public-proxy.ts           # :8080, one origin for both
cloudflared tunnel --url http://127.0.0.1:8080
```

Bun is the package manager and the local script runtime: `bun.lock` is the
lockfile, the workspace is declared in the root `package.json`, and every script
(including the apps, eve's CLI and Next.js) runs on Bun.

The deployed agent is the exception: Vercel runs it on **Node.js** (`nodejs24.x`).
Bun's own Vercel runtime cannot write its startup files on a read-only
`/var/task`, so `apps/agent/package.json` pins `engines.node` and its build runs
the eve CLI on `node`; Nitro then emits the Node function runtime. Runtime code
that the function imports is therefore runtime-agnostic — `node:fs/promises`,
`node:crypto`, `node:os`, `node:path` — and file caches fall back to `os.tmpdir()`
when `VERCEL` is set, because only `/tmp` is writable there. Bun-only APIs stay in
local scripts (`Bun.$`, `Bun.serve`, `Bun.spawn`, `Bun.sleep`).

Tests stay on Vitest (the user prefers it over `bun test`) and run under Bun with
`bun --bun x vitest run`; the suites use Bun globals themselves, but the source
they import does not need them. `packages/ranker` and `apps/agent` each carry a
`vitest.config.ts` that inlines `zod`, so Vite's ESM transform handles it rather
than Bun's CJS/ESM interop.

Then register the webhook (the URL is the tunnel plus `/eve/v1/sendblue`):

```bash
npx @sendblue/cli webhooks add https://<tunnel>/eve/v1/sendblue --type receive
```

### Environment variables

Each app declares its env in a committed `.env.schema` — types, defaults,
required/optional, and which values are sensitive — and code reads it through
Varlock's typed `ENV` instead of raw `process.env`:

- `apps/web/.env.schema` — loaded by the Varlock Next.js integration; the
  `@next/env` override lives in the root `package.json` `overrides`: Next's
  `@next/env` resolves to `@varlock/nextjs-integration`, exactly as the old
  npm-alias override did.
- `apps/agent/.env.schema` — loaded with `varlock run` (`bun run dev`,
  `bun run start`, `scripts/run-local.ts`). A Vercel function has no varlock CLI,
  so `lib/env.ts` falls back to `process.env` there with the same defaults.

`bun run env:check` loads and validates both. Values live only in `.env.local`
(gitignored) or the platform's environment.

| Variable | Where | Purpose |
| --- | --- | --- |
| `OPENCODE_API_KEY` / `OPENCODE_MODEL` / `OPENCODE_SESSION` | agent | Chat model (preferred) |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | agent | Chat model fallback |
| `AI_GATEWAY_API_KEY` | agent (deploy) | Gateway model |
| `FIRECRAWL_API_KEY` | agent | Menu extraction |
| `ORS_API_KEY` | agent | Travel times |
| `SENDBLUE_API_KEY`, `SENDBLUE_API_SECRET`, `SENDBLUE_FROM_NUMBER` | agent | iMessage |
| `SENDBLUE_WEBHOOK_SECRET` | agent | Optional webhook check |
| `TASTE_FORM_BASE_URL` | agent | Public web origin used in links |
| `TASTE_FORM_ORIGIN` | agent | CORS allow-list for the form |
| `RP_LIVE_DATA` | agent | `0` pins the demo fixture |
| `RP_MAX_CANDIDATES`, `RP_MENU_LIMIT`, `RP_OSM_TILES` | agent | Discovery tuning |
| `AGENT_BASE_URL` | web | Server-side fetch for the board |
| `AGENT_INTERNAL_URL` | web | `/eve/*` rewrite target |

Secrets belong in `apps/*/.env.local` (gitignored). Nothing in this repo contains
a key. `.env.example` is only a list of names; `.env.schema` is authoritative.

### Demo script

```bash
# 1. three real people fill the live form (Playwright, three geolocations)
GROUP_ID=grp_xxx GROUP_TOKEN=rp-taste-grp_xxx \
  bun apps/web/scripts/demo-e2e.ts

# 2. screenshots at both widths
BOARD_GROUP_ID=grp_xxx bun apps/web/scripts/screenshots.ts

# 3. the ranker alone, against the fixture
bun run rank

# 4. the 1200×630 share card in `apps/web/public/og.png`, after copy or brand changes
bun apps/web/scripts/og-image.ts
```

`POST /eve/v1/console` drives the whole chat path with no provider:

```bash
curl -X POST http://127.0.0.1:2000/eve/v1/console \
  -H 'content-type: application/json' \
  -d '{"threadId":"console:imessage-grp_demo","text":"dinner for 3","userName":"Aisha"}'
```

---

## Deploy to Vercel

Both apps are separate projects, deployed from the repository root so the Bun
workspace (and `packages/ranker`) is available to the build. Each project's Root
Directory is set to its app, and Vercel installs the workspace with
`bun install --frozen-lockfile` from `bun.lock`:

```bash
vercel deploy --prod --project restapronto-web   --scope <team>
vercel deploy --prod --project restapronto-agent --scope <team>
```

- **`apps/web`** — plain Next.js. `vercel.json` sets the framework, pins
  `"bunVersion": "1.4.x"` (Vercel only accepts `1.4.x` or `1.x`, and `1.x` still
  means Bun 1.3.14 — this repo matches the 1.4 line it is developed on), and uses
  Bun for install and build. Env:
  `AGENT_BASE_URL`, `AGENT_INTERNAL_URL` (the agent's deployment URL),
  `NEXT_PUBLIC_BOT_NUMBER`. Varlock freezes the resolved env into the build on
  Vercel, so the project also needs `_VARLOCK_ENV_KEY` (generate one with
  `varlock generate-key`) set for **both** the build and the runtime.
- **`apps/agent`** — `eve build` runs in the hosted build and writes Vercel Build
  Output. Vercel hosts the workflow world, so a session survives a redeploy. Env:
  the model key, `FIRECRAWL_API_KEY`, `ORS_API_KEY`, Sendblue credentials,
  `TASTE_FORM_BASE_URL`, `TASTE_FORM_ORIGIN`, and `RP_POC_ALLOW_ANONYMOUS=1` for a
  demo whose routes are called without OIDC (Sendblue, the form, the console).

### State on a deployment

A serverless function's filesystem is read-only and thrown away, so the round
registry does not live in `.eve/poc-state` there. `lib/state-store.ts` picks a
backend from the environment:

- **files** (`.eve/poc-state`) locally and in tests;
- **Vercel Blob** whenever a Blob store is connected to the project. Connecting a
  private store injects `BLOB_STORE_ID`, and the runtime's OIDC token
  authenticates reads and writes — no token is copied around.

Free tier only: the Blob store used here is on the Hobby plan, and no paid plan,
add-on, or card is part of this build.

### Internal notices never reach a phone

eve posts a notice into the thread when a turn fails or a finished reply cannot
be delivered ("I finished, but couldn't deliver my answer…", with an error id).
`lib/outbound-guard.ts` drops those before the provider call and logs them with
their error id; a model-written apology still goes through.

---

## What is verified, and what is not

**Verified on this machine (Dec 11, 2026 — all Bun):**

- `bun install --frozen-lockfile` — no changes, `bun.lock` is current.
- `bun run typecheck`, `bun run test` (Vitest under Bun: ranker 78 tests, agent
  16 tests), `bun run build` (Next said `✨ loaded by varlock ✨`, `eve build`
  wrote `.output`), `bun run --filter web lint`, `bun run env:check`, and
  `bun apps/agent/scripts/prove-eve.ts` (9 checkpoints, SIGKILL restart
  included).
- `rg 'from ["']node:'` over `apps packages scripts` returns nothing.

**Verified earlier (Dec 9, 2026, when the repo still ran on pnpm and Node):**

- `typecheck` and `test` (ranker 78 tests, agent 11 tests at the time).
- **Live data:** a 3-person round from three Playwright geolocations produced
  **40 candidates from 419 OSM places, 11 scraped menus, ORS travel times**, and
  an S/A/B board (`Zaytinya` S, `STK Steakhouse` A, two `Busboys and Poets`
  locations A/B, 36 rejected with reasons).
- **The chat path:** inbound webhook → eve session → model → `start_taste_round`
  → link posted → 3 submissions → tiers posted back into the same thread.
- **The web form and board** at 390 and 1440, screenshots in `artifacts/`.
- **Sendblue outbound** reaches the Sendblue API and the sandbox returns its
  documented errors (`300 characters`, `carrier blocks links`).

**Not verified — stated plainly:**

- **A real inbound text from the owner's phone, on the deployment.** Sendblue's sandbox requires the
  contact to text the bot first; no reply arrived during the build, so the last
  mile is unproven. The deployed webhook is registered with Sendblue and answers
  unauthenticated requests, and the console path proves the same code path on the
  deployment, but that is not a carrier delivery.
- **Full-length Sendblue delivery** (links and tier messages) — blocked by the
  same first-reply rule.
- **Linq.** Stub only.
- **Real iMessage rendering.** Screenshots are headless Chromium.
- **Halal verification.** No halal dish was verified from the scraped menus; the
  filter rejected rather than guessed, which is correct but means the demo group
  has no halal eater.
- **Concurrent submissions.** The Blob-backed registry is read-modify-write, so
  two taps landing in the same instant can lose one; the round count is not a
  transaction.

---

## Known limitations

- Overpass is tried first, but shared IPs get banned; the OSM API fallback tiles
  the search area, so a very wide radius means fewer tiles than the circle.
- Firecrawl yields menus for roughly a quarter of candidates with a website;
  the rest stay "unverified" and are rejected for anyone with a diet.
- Ratings are a listing heuristic, not reviews. Tiers are relative to what the
  group can get, with absolute floors.
- The results board reads the agent's stored result; it is not a live query.
- The local demo runs a quick tunnel that expires; the URLs in chat age out.

---

## License

Private demo build. Not for redistribution.
