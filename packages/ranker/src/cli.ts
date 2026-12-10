#!/usr/bin/env node
import { DC_PEOPLE, DC_RESTAURANTS } from "./fixtures/dc.js";
import { applyExtraction, firecrawlExtractor } from "./firecrawl.js";
import { rank } from "./rank.js";
import { renderRankResult } from "./render.js";
import { haversineRouter, resolveRouter, withHaversineFallback } from "./router.js";
import type { Candidate, Person } from "./types.js";

interface CliArgs {
  json: boolean;
  offline: boolean;
  enrich: boolean;
  people?: string;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = { json: false, offline: false, enrich: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--json") args.json = true;
    else if (arg === "--offline") args.offline = true;
    else if (arg === "--enrich-menus") args.enrich = true;
    else if (arg === "--people") args.people = argv[++i];
    else if (arg === "--help" || arg === "-h") {
      printHelp();
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return args;
}

function printHelp(): void {
  console.log(`restapronto ranker

Usage:
  pnpm rank [flags]

Flags:
  --offline         force the labeled haversine fallback (no OSRM call)
  --json            print the full RankResult as JSON
  --enrich-menus    replace fixture menus with Firecrawl extractions (needs FIRECRAWL_API_KEY)
  --people <path>   JSON file with { people: Person[], candidates?: Candidate[] }

Fixture data only: the restaurants and menus in src/fixtures/dc.ts are hand-written for this demo.`);
}

async function loadPeople(path: string | undefined): Promise<Person[]> {
  if (!path) return DC_PEOPLE;
  const { readFile } = await import("node:fs/promises");
  const parsed = JSON.parse(await readFile(path, "utf8")) as { people?: Person[] };
  if (!Array.isArray(parsed.people)) throw new Error(`${path} needs a "people" array`);
  return parsed.people;
}

async function loadCandidates(path: string | undefined): Promise<Candidate[]> {
  if (!path) return DC_RESTAURANTS;
  const { readFile } = await import("node:fs/promises");
  const parsed = JSON.parse(await readFile(path, "utf8")) as { candidates?: Candidate[] };
  if (!Array.isArray(parsed.candidates)) throw new Error(`${path} needs a "candidates" array`);
  return parsed.candidates;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const people = await loadPeople(args.people);
  let candidates = await loadCandidates(args.people);

  if (args.enrich) {
    const extractor = firecrawlExtractor();
    if (!extractor.enabled) {
      console.error("! FIRECRAWL_API_KEY is not set — skipping menu enrichment (fixture menus kept)");
    } else {
      const enriched: Candidate[] = [];
      for (const candidate of candidates) {
        const url = (candidate as Candidate & { menuUrl?: string }).menuUrl;
        if (!url) {
          enriched.push(candidate);
          continue;
        }
        try {
          const extraction = await extractor.extract(url);
          enriched.push(applyExtraction(candidate, extraction));
          console.error(`✓ Firecrawl extracted ${extraction.menuItems.length} items for ${candidate.name}`);
        } catch (error) {
          console.error(`! Firecrawl failed for ${candidate.name}: ${(error as Error).message}`);
          enriched.push({ ...candidate, menuEvidence: "unknown", menuItems: [] });
        }
      }
      candidates = enriched;
    }
  }

  let router = haversineRouter();
  const routerNotes: string[] = [];
  if (!args.offline) {
    const resolved = await resolveRouter();
    if (resolved.note) routerNotes.push(resolved.note);
    const wrapped = withHaversineFallback(resolved.router);
    router = wrapped.router;
    routerNotes.push(...wrapped.notes);
  }

  const started = Date.now();
  const result = await rank(people, candidates, { router });
  const elapsed = Date.now() - started;
  // Printed after the run: a mid-ranking fallback note only exists once the table calls happened.
  for (const note of routerNotes) console.error(`! ${note}`);

  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(renderRankResult(result));
    console.error(`\nranked in ${elapsed}ms using ${result.meta.router}`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
