import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight, MapPin, Route, Sparkles } from "lucide-react";
import { formatMinutes, shownMinutes } from "@rp/ranker";
import { ENV } from "varlock/env";

import { BrandMark, Page } from "@/components/app-shell";
import { Band } from "@/components/ui/band";
import { shareMetadata } from "@/lib/share-metadata";
import { cn } from "cn";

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

/**
 * The board JSON from the agent.
 *
 * `cache()` keeps the metadata pass and the render pass to one request: a
 * link preview and a reader must never see two different boards.
 */
const fetchBoard = cache(async (groupId: string): Promise<Board | null> => {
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
});

const TIER_STYLE: Record<"S" | "A" | "B", { badge: string; label: string }> = {
  S: { badge: "bg-black text-white", label: "Fits everyone" },
  A: { badge: "bg-primary text-white", label: "Strong, one small catch" },
  B: { badge: "bg-black/8 text-black", label: "Workable" },
};

/**
 * The link preview for a board.
 *
 * A shared board should say which place won and for how many people, not repeat
 * the landing page title — that is the difference between a link a group taps
 * and a link they scroll past. A group whose board is still cooking gets its own
 * honest card instead of a 404.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ groupId: string }>;
}): Promise<Metadata> {
  const { groupId } = await params;
  const path = `/r/${groupId}`;
  const board = await fetchBoard(groupId);

  if (!board) {
    return shareMetadata({
      title: "The board is still cooking",
      description:
        "The group's picks land here as soon as everyone has tapped the form — one tap each, then real restaurants that work for every person.",
      path,
    });
  }

  const { result } = board;
  const people = result.meta.people;
  const peopleLabel = `${people} ${people === 1 ? "person" : "people"}`;
  const top = result.tiers.flatMap((tier) => tier.entries)[0];

  if (!top) {
    return shareMetadata({
      title: `No place clears every rule for ${peopleLabel}`,
      description: `The board for ${peopleLabel} shows exactly which diet, budget or travel rule ruled each place out.`,
      path,
    });
  }

  return shareMetadata({
    title: `${top.name} for ${peopleLabel}`,
    description: `${top.tier}-tier pick for ${peopleLabel} — worst trip ${formatMinutes(
      result.midpoint.maxMinutes,
    )}, and ${result.meta.candidatesOut} of ${result.meta.candidatesIn} places cleared every diet, budget and travel rule.`,
    path,
  });
}

export default async function ResultsPage({ params }: { params: Promise<{ groupId: string }> }) {
  const { groupId } = await params;
  const board = await fetchBoard(groupId);

  return (
    <Page className="min-h-dvh bg-background">
      {!board ? <EmptyBoard /> : <BoardView board={board} />}
    </Page>
  );
}

/** The header that sits on the dark band at the top of every board state. */
function BoardHeader() {
  return (
    <div className="flex items-center justify-between">
      <BrandMark className="text-white" />
      <Link
        href="/"
        className="inline-flex items-center gap-[7px] rounded-pill border border-white/15 bg-white/10 px-[16px] py-[10px] fs-13 leading-none font-semibold text-white/75 transition-colors duration-150 hover:bg-white/15"
      >
        <ArrowLeft className="size-[13px]" strokeWidth={2.4} />
        home
      </Link>
    </div>
  );
}

function EmptyBoard() {
  return (
    <>
      <Band theme="dark" className="pt-u-32 pb-u-120 mobile:pb-u-64">
        <div className="mx-auto w-u-1120 mobile:w-u-358">
          <BoardHeader />
          <p className="mt-u-120 fs-13 font-semibold tracking-[0.14em] text-(color:--sk-muted) uppercase mobile:mt-u-64">
            The board
          </p>
          <h1 className="mt-u-24 fs-96 leading-[92%] tracking-display mobile:fs-52">
            Still cooking.
          </h1>
        </div>
      </Band>

      <Band className="bg-white py-u-120 mobile:py-u-64">
        <div className="mx-auto w-u-560 mobile:w-u-358">
          <span className="grid size-[60px] place-items-center rounded-full bg-tint text-primary">
            <Sparkles className="size-[26px]" strokeWidth={2.2} />
          </span>
          <p className="mt-u-24 fs-22 leading-[135%] text-black/55 mobile:fs-17">
            The board appears here the moment everyone has tapped the form. The bot posts it in
            the group chat too — this page is just the readable version.
          </p>
          <Link
            href="/"
            className="mt-u-32 inline-flex h-[3.25rem] items-center gap-[8px] rounded-pill bg-black px-[24px] fs-15 font-semibold text-white transition-transform duration-150 ease-out active:scale-[0.98]"
          >
            Back to restapronto
            <ArrowUpRight className="size-[15px]" strokeWidth={2.6} />
          </Link>
        </div>
      </Band>
    </>
  );
}

function BoardView({ board }: { board: Board }) {
  const { result, discovery } = board;
  const entries = result.tiers.flatMap((tier) => tier.entries);
  const headline = entries[0];

  return (
    <>
      <Band theme="dark" className="pt-u-32 pb-u-100 mobile:pb-u-56">
        <div className="mx-auto w-u-1120 mobile:w-u-358">
          <BoardHeader />

          <p className="mt-u-120 fs-13 font-semibold tracking-[0.14em] text-(color:--sk-muted) uppercase mobile:mt-u-64">
            The board · {result.meta.people}{" "}
            {result.meta.people === 1 ? "person" : "people"}
          </p>

          {headline ? (
            <h1 className="mt-u-24 fs-96 leading-[92%] tracking-display mobile:fs-52">
              Tonight:{" "}
              <span className="text-gradient bg-(image:--gradient-word-3)">{headline.name}</span>
              <span className="text-accent">.</span>
            </h1>
          ) : (
            <h1 className="mt-u-24 fs-96 leading-[92%] tracking-display mobile:fs-52">
              No place clears every rule.
            </h1>
          )}

          <p className="mt-u-24 max-w-[38rem] fs-18 leading-[140%] text-(color:--sk-muted) mobile:mt-u-16 mobile:fs-16">
            Fair midpoint at {result.midpoint.lat.toFixed(4)}, {result.midpoint.lng.toFixed(4)}.
            Worst one-way trip: {formatMinutes(result.midpoint.maxMinutes)}.
            {discovery
              ? ` ${discovery.candidates} live places from OpenStreetMap, ${discovery.menus} with a scraped menu.`
              : " Restaurant data: demo fixture."}
          </p>

          <div className="mt-u-32 flex flex-wrap gap-u-8 mobile:mt-u-24">
            <Pill tone="dark" icon={<MapPin className="size-[12px]" />}>
              {result.meta.candidatesOut}/{result.meta.candidatesIn} cleared the filters
            </Pill>
            <Pill tone="dark" icon={<Route className="size-[12px]" />}>
              travel: {result.meta.router}
            </Pill>
            {result.meta.routerNote && <Pill tone="dark">{result.meta.routerNote}</Pill>}
          </div>
        </div>
      </Band>

      <Band className="bg-white pt-u-100 pb-u-60 mobile:pt-u-56 mobile:pb-u-32">
        <div className="mx-auto w-u-1120 mobile:w-u-358">
          {result.tiers.map((bucket) => {
            if (bucket.entries.length === 0) return null;
            return (
              <section key={bucket.tier} className="mt-u-72 first:mt-0 mobile:mt-u-40">
                <div className="flex items-baseline gap-[10px]">
                  <h2 className="fs-44 leading-none tracking-title mobile:fs-28">
                    {bucket.tier} tier
                  </h2>
                  <span className="fs-15 text-black/45 mobile:fs-13">
                    {TIER_STYLE[bucket.tier].label}
                  </span>
                </div>
                <div className="mt-u-24 flex flex-col gap-u-12 mobile:mt-u-16">
                  {bucket.entries.map((entry) => (
                    <EntryCard key={`${bucket.tier}-${entry.name}`} entry={entry} />
                  ))}
                </div>
              </section>
            );
          })}

          {entries.length === 0 && (
            <p className="rounded-[24px] border border-black/10 bg-[#fdfaf6] p-u-28 fs-17 leading-[140%] text-black/55">
              Every candidate failed a hard rule — the reasons are below. That is a real answer:
              the group&rsquo;s constraints (diet, budget, travel) do not overlap anywhere tonight.
            </p>
          )}
        </div>
      </Band>

      {result.stretch.length > 0 && (
        <Band theme="warm" className="py-u-100 mobile:py-u-56">
          <div className="mx-auto w-u-1120 mobile:w-u-358">
            <h2 className="fs-44 leading-none tracking-title mobile:fs-28">Stretch picks</h2>
            <p className="mt-u-12 fs-16 leading-[135%] text-(color:--sk-muted) mobile:fs-14">
              Over someone&rsquo;s budget, shown only because the shortlist is thin.
            </p>
            <div className="mt-u-32 flex flex-col gap-u-12 mobile:mt-u-20">
              {result.stretch.map((entry) => (
                <EntryCard key={`stretch-${entry.name}`} entry={entry} />
              ))}
            </div>
          </div>
        </Band>
      )}

      {result.rejected.length > 0 && (
        <Band className="bg-white py-u-60 mobile:py-u-32">
          <div className="mx-auto w-u-1120 mobile:w-u-358">
            <details className="group rounded-[24px] border border-black/10 bg-[#fdfaf6] p-u-24 open:bg-white">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-[12px] fs-17 font-semibold">
                <span>Why {result.rejected.length} other places were ruled out</span>
                <span className="grid size-[26px] shrink-0 place-items-center rounded-full border border-black/12 text-black/50 transition-transform duration-200 group-open:rotate-45">
                  +
                </span>
              </summary>
              <ul className="mt-u-20 grid grid-cols-2 gap-u-8 mobile:grid-cols-1">
                {result.rejected.slice(0, 12).map((item) => (
                  <li
                    key={item.name}
                    className="rounded-[16px] bg-black/[0.03] px-[14px] py-[10px] fs-13 leading-[140%] text-black/55"
                  >
                    <span className="font-semibold text-black">{item.name}</span> —{" "}
                    {item.reasons.slice(0, 2).join("; ")}
                  </li>
                ))}
              </ul>
            </details>
          </div>
        </Band>
      )}

      <Band className="bg-white pb-u-64">
        <div className="mx-auto w-u-1120 border-t border-black/8 pt-u-24 text-center fs-12 text-black/40 mobile:w-u-358">
          Ratings marked <span className="font-semibold text-black/60">est.</span> come from
          OpenStreetMap listing data, not reviews. Prices marked with ~ are estimated until a menu
          is scraped.
        </div>
      </Band>
    </>
  );
}

function Pill({
  children,
  icon,
  tone = "light",
}: {
  children: React.ReactNode;
  icon?: React.ReactNode;
  tone?: "light" | "dark";
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-[6px] rounded-pill border px-[12px] py-[7px] fs-12 leading-none font-semibold",
        tone === "dark"
          ? "border-white/15 bg-white/8 text-white/65"
          : "border-black/10 bg-white text-black/55",
      )}
    >
      {icon}
      {children}
    </span>
  );
}

function EntryCard({ entry }: { entry: Entry }) {
  const style = TIER_STYLE[entry.tier];

  return (
    <article className="overflow-hidden rounded-[28px] border border-black/10 bg-white transition-shadow duration-200 hover:shadow-[0_26px_50px_-34px_rgb(0_0_0/0.5)] mobile:rounded-[22px]">
      <div className="flex items-start gap-u-16 p-u-24 mobile:gap-[12px] mobile:p-u-18">
        <span
          className={cn(
            "grid size-[42px] shrink-0 place-items-center rounded-[14px] fs-18 font-semibold leading-none mobile:size-[36px] mobile:rounded-[12px] mobile:fs-16",
            style.badge,
          )}
        >
          {entry.tier}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="fs-28 leading-[105%] tracking-title text-balance mobile:fs-22">
            {entry.menuUrl ? (
              <a
                href={entry.menuUrl}
                target="_blank"
                rel="noreferrer"
                className="underline decoration-black/20 decoration-[2px] underline-offset-[4px] transition-colors hover:decoration-primary"
              >
                {entry.name}
              </a>
            ) : (
              entry.name
            )}
          </h3>
          <p className="mt-[8px] fs-14 leading-none font-medium text-black/45 mobile:fs-12">
            {"$".repeat(entry.price)}
            {entry.priceSource === "menu" ? "" : "~"} · {entry.rating.toFixed(1)}
            {entry.ratingSource === "osm-heuristic" ? "/5 est." : "★"} · {entry.groupScore} pts ·{" "}
            {entry.cuisines.slice(0, 3).join(" / ")}
          </p>
          <p className="mt-u-12 fs-16 leading-[140%] mobile:fs-15">{entry.groupReason}</p>
          {entry.conflictTolerated && (
            <p className="mt-u-8 fs-13 leading-[135%] text-black/45">
              tolerated conflict: {entry.conflictTolerated}
            </p>
          )}
          {entry.stretchReason && (
            <p className="mt-u-8 fs-13 leading-[135%] font-semibold text-accent">
              {entry.stretchReason}
            </p>
          )}
        </div>
      </div>
      <ul className="border-t border-black/8 bg-[#fdfaf6]">
        {entry.people.map((person) => (
          <li
            key={person.name}
            className="flex items-start gap-[10px] border-b border-black/6 px-u-24 py-[10px] last:border-0 mobile:px-u-18"
          >
            <span className="mt-[1px] grid size-[24px] shrink-0 place-items-center rounded-full border border-black/8 bg-white fs-10 font-semibold tracking-[0.02em] uppercase text-black/60">
              {person.name.slice(0, 2)}
            </span>
            <p className="fs-14 leading-[140%] text-black/50 mobile:fs-13">
              <span className="font-semibold text-black">{person.name}</span>{" "}
              <span className="text-black/25">·</span>{" "}
              {shownMinutes(person.minutes, person.reason)} min{" "}
              <span className="text-black/25">·</span> {person.reason}
            </p>
          </li>
        ))}
      </ul>
    </article>
  );
}
