import Link from "next/link";
import { ArrowLeft, MapPin, Route, Sparkles, Utensils } from "lucide-react";
import { ENV } from "varlock/env";

export const instant = false;

/**
 * `/r/[groupId]` — the web board.
 *
 * The same structured `RankResult` the bot posts to the chat, rendered so a group
 * can scroll the reasons instead of squinting at a text bubble. Not a re-parse of
 * the message: the agent stores the ranker output and serves it as JSON.
 */

interface PersonResult {
  name: string;
  minutes: number;
  score: number;
  reason: string;
  dietMatches: Record<string, string[]>;
}

interface Entry {
  name: string;
  neighborhood?: string;
  cuisines: string[];
  rating: number;
  ratingSource?: "listing" | "osm-heuristic";
  price: number;
  priceSource?: "menu" | "estimated";
  menuUrl?: string;
  tier: "S" | "A" | "B";
  groupScore: number;
  groupReason: string;
  conflictTolerated?: string;
  diversityAdjusted?: boolean;
  stretchReason?: string;
  people: PersonResult[];
}

interface Board {
  groupId: string;
  createdAt: string;
  summary: string;
  discovery?: {
    source: string;
    center: { lat: number; lng: number };
    radiusM: number;
    placesFound: number;
    candidates: number;
    menus: number;
    note?: string;
  };
  result: {
    midpoint: { lat: number; lng: number; label: string; maxMinutes: number; router: string };
    tiers: { tier: "S" | "A" | "B"; entries: Entry[] }[];
    stretch: Entry[];
    rejected: { name: string; reasons: string[] }[];
    meta: {
      router: string;
      routerNote?: string;
      people: number;
      candidatesIn: number;
      candidatesOut: number;
    };
  };
}

async function fetchBoard(groupId: string): Promise<Board | null> {
  const base = (ENV.AGENT_BASE_URL ?? "http://127.0.0.1:2000").replace(/\/+$/, "");
  try {
    const response = await fetch(`${base}/eve/v1/taste/result?groupId=${encodeURIComponent(groupId)}`, {
      cache: "no-store",
    });
    if (!response.ok) return null;
    return (await response.json()) as Board;
  } catch {
    return null;
  }
}

const TIER_STYLE: Record<"S" | "A" | "B", { badge: string; label: string }> = {
  S: { badge: "bg-foreground text-background", label: "Fits everyone" },
  A: { badge: "bg-brand text-brand-foreground", label: "Strong, one small catch" },
  B: { badge: "bg-muted text-foreground", label: "Workable" },
};

export default async function ResultsPage({ params }: { params: Promise<{ groupId: string }> }) {
  const { groupId } = await params;
  const board = await fetchBoard(groupId);

  return (
    <main className="mx-auto min-h-dvh w-full max-w-2xl px-5 pt-5 pb-16">
      <header className="mb-6 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="grid size-8 place-items-center rounded-full bg-brand text-brand-foreground">
            <Utensils className="size-3.5" strokeWidth={2.5} />
          </span>
          <span className="text-sm font-black tracking-tight lowercase">restapronto</span>
        </div>
        <Link
          href="/"
          className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" />
          home
        </Link>
      </header>

      {!board ? (
        <EmptyBoard />
      ) : (
        <BoardView board={board} />
      )}
    </main>
  );
}

function EmptyBoard() {
  return (
    <div className="rounded-[2rem] border border-border bg-card p-8 text-center">
      <div className="mx-auto grid size-14 place-items-center rounded-full bg-brand-soft text-brand-foreground">
        <Sparkles className="size-6" />
      </div>
      <h1 className="mt-5 text-2xl font-black tracking-tight">Still cooking.</h1>
      <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
        The board appears here the moment everyone has tapped the form. The bot posts it in the
        group chat too — this page is just the readable version.
      </p>
      <Link
        href="/"
        className="mt-6 inline-flex h-11 items-center rounded-full bg-foreground px-5 text-sm font-bold text-background"
      >
        Back to restapronto
      </Link>
    </div>
  );
}

function BoardView({ board }: { board: Board }) {
  const { result, discovery } = board;
  const entries = result.tiers.flatMap((tier) => tier.entries);

  return (
    <div className="space-y-6">
      <section>
        <p className="text-[11px] font-bold tracking-[0.14em] text-muted-foreground uppercase">
          The board · {result.meta.people} {result.meta.people === 1 ? "person" : "people"}
        </p>
        <h1 className="mt-2 text-[2.1rem] leading-[1.02] font-black tracking-tight text-balance">
          {entries[0] ? `Tonight: ${entries[0].name}.` : "No place clears every rule."}
        </h1>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
          Fair midpoint at {result.midpoint.lat.toFixed(4)}, {result.midpoint.lng.toFixed(4)}.
          Worst one-way trip: {Math.round(result.midpoint.maxMinutes)} min.
          {discovery
            ? ` ${discovery.candidates} live places from OpenStreetMap, ${discovery.menus} with a scraped menu.`
            : " Restaurant data: demo fixture."}
        </p>
        <div className="mt-4 flex flex-wrap gap-2 text-[11px] font-semibold">
          <Pill icon={<MapPin className="size-3" />}>
            {result.meta.candidatesOut}/{result.meta.candidatesIn} cleared the filters
          </Pill>
          <Pill icon={<Route className="size-3" />}>travel: {result.meta.router}</Pill>
          {result.meta.routerNote && <Pill>{result.meta.routerNote}</Pill>}
        </div>
      </section>

      {result.tiers.map((bucket) => {
        if (bucket.entries.length === 0) return null;
        return (
          <section key={bucket.tier} className="space-y-3">
            <div className="flex items-baseline gap-2">
              <h2 className="text-lg font-black tracking-tight">{bucket.tier} tier</h2>
              <span className="text-xs font-medium text-muted-foreground">
                {TIER_STYLE[bucket.tier].label}
              </span>
            </div>
            {bucket.entries.map((entry) => (
              <EntryCard key={`${bucket.tier}-${entry.name}`} entry={entry} />
            ))}
          </section>
        );
      })}

      {entries.length === 0 && (
        <p className="rounded-2xl border border-border bg-card p-5 text-sm text-muted-foreground">
          Every candidate failed a hard rule — the reasons are below. That is a real answer: the
          group&rsquo;s constraints (diet, budget, travel) do not overlap anywhere tonight.
        </p>
      )}

      {result.stretch.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-black tracking-tight">Stretch picks</h2>
          <p className="text-xs text-muted-foreground">
            Over someone&rsquo;s budget, shown only because the shortlist is thin.
          </p>
          {result.stretch.map((entry) => (
            <EntryCard key={`stretch-${entry.name}`} entry={entry} />
          ))}
        </section>
      )}

      {result.rejected.length > 0 && (
        <details className="rounded-2xl border border-border bg-card p-4">
          <summary className="cursor-pointer text-sm font-bold">
            Why {result.rejected.length} other places were ruled out
          </summary>
          <ul className="mt-3 space-y-2">
            {result.rejected.slice(0, 12).map((item) => (
              <li key={item.name} className="text-xs leading-relaxed text-muted-foreground">
                <span className="font-semibold text-foreground">{item.name}</span> —{" "}
                {item.reasons.slice(0, 2).join("; ")}
              </li>
            ))}
          </ul>
        </details>
      )}

      <footer className="pt-2 text-center text-[11px] text-muted-foreground">
        Ratings marked <span className="font-semibold">est.</span> come from OpenStreetMap listing
        data, not reviews. Prices marked with ~ are estimated until a menu is scraped.
      </footer>
    </div>
  );
}

function Pill({ children, icon }: { children: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-muted-foreground">
      {icon}
      {children}
    </span>
  );
}

function EntryCard({ entry }: { entry: Entry }) {
  const style = TIER_STYLE[entry.tier];
  return (
    <article className="overflow-hidden rounded-[1.6rem] border border-border bg-card shadow-[0_1px_0_rgba(0,0,0,0.03)]">
      <div className="flex items-start gap-3 p-4">
        <span className={cnTier(style.badge)}>{entry.tier}</span>
        <div className="min-w-0 flex-1">
          <h3 className="text-lg leading-tight font-black tracking-tight">
            {entry.menuUrl ? (
              <a href={entry.menuUrl} target="_blank" rel="noreferrer" className="hover:underline">
                {entry.name}
              </a>
            ) : (
              entry.name
            )}
          </h3>
          <p className="mt-1 text-[11px] font-semibold text-muted-foreground">
            {"$".repeat(entry.price)}
            {entry.priceSource === "menu" ? "" : "~"} · {entry.rating.toFixed(1)}
            {entry.ratingSource === "osm-heuristic" ? "/5 est." : "★"} · {entry.groupScore} pts ·{" "}
            {entry.cuisines.slice(0, 3).join(" / ")}
          </p>
          <p className="mt-2 text-sm leading-relaxed">{entry.groupReason}</p>
          {entry.conflictTolerated && (
            <p className="mt-1 text-xs text-muted-foreground">
              tolerated conflict: {entry.conflictTolerated}
            </p>
          )}
          {entry.stretchReason && (
            <p className="mt-1 text-xs font-semibold text-destructive/80">{entry.stretchReason}</p>
          )}
        </div>
      </div>
      <ul className="divide-y divide-border border-t border-border bg-muted/30">
        {entry.people.map((person) => (
          <li key={person.name} className="flex gap-3 px-4 py-2.5">
            <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-background text-[10px] font-black uppercase">
              {person.name.slice(0, 2)}
            </span>
            <p className="text-[12px] leading-relaxed text-muted-foreground">
              <span className="font-bold text-foreground">{person.name}</span>{" "}
              <span className="text-foreground/40">·</span> {Math.round(person.minutes)} min{" "}
              <span className="text-foreground/40">·</span> {person.reason}
            </p>
          </li>
        ))}
      </ul>
    </article>
  );
}

function cnTier(className: string): string {
  return `grid size-9 shrink-0 place-items-center rounded-xl text-sm font-black ${className}`;
}
