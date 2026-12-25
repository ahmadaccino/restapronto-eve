import type { FindSpotsStage } from "@rp/ranker";
import { Check, LoaderCircle } from "lucide-react";
import * as motion from "motion/react-client";
import { cn } from "cn";

import { townName, type FindSpotsPart } from "@/components/chat/types";

const STAGES: FindSpotsStage[] = ["locating", "searching", "routing"];

function joined(names: string[]): string {
  return names.length < 3 ? names.join(" & ") : `${names.slice(0, -1).join(", ")} & ${names.at(-1)}`;
}

/** What the search is doing, filled in as the tool call and its progress stream. */
export function SearchProgress({ part, live }: { part: FindSpotsPart; live: boolean }) {
  const progress = part.state === "output-available" && part.output.status === "progress" ? part.output : undefined;
  // While the model is still writing the call, any field can be missing.
  const places = (part.input?.origins ?? []).flatMap((origin) => (origin?.location ? [townName(origin.location)] : []));
  const craving = part.input?.query;
  const current = progress ? STAGES.indexOf(progress.stage) : 0;

  const steps = [
    places.length > 1 ? `Finding the midpoint between ${joined(places)}` : `Finding ${places[0] ?? "everyone"} on the map`,
    `Discovering ${craving ?? "matching"} spots${progress?.midpoint?.label ? ` around ${progress.midpoint.label}` : ""}`,
    progress?.found ? `Checking drive times to ${progress.found} places` : "Checking drive times",
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: [0.215, 0.61, 0.355, 1] }}
      data-testid="search-progress"
      className="overflow-hidden rounded-3xl border border-black/8 bg-white p-5 shadow-pill"
    >
      <ol className="flex flex-col gap-3">
        {steps.map((step, index) => {
          const done = index < current;
          const active = index === current && live;
          return (
            <li
              key={index}
              className={cn(
                "flex items-start gap-3 text-[15px] leading-6 transition-colors",
                active ? "text-black" : "text-black/50",
              )}
            >
              <span className="grid size-6 shrink-0 place-items-center">
                {done ? (
                  <Check aria-hidden className="size-4 text-primary" />
                ) : active ? (
                  <LoaderCircle aria-hidden className="size-4 animate-spin text-primary motion-reduce:animate-none" />
                ) : (
                  <span aria-hidden className="size-1.5 rounded-full bg-black/20" />
                )}
              </span>
              {step}
            </li>
          );
        })}
      </ol>
      {live ? (
        <div aria-hidden className="mt-5 grid gap-3 sm:grid-cols-2">
          {[0, 1].map((card) => (
            <div key={card} className="animate-pulse rounded-2xl bg-black/4 p-4 motion-reduce:animate-none">
              <div className="h-4 w-2/3 rounded-full bg-black/8" />
              <div className="mt-3 h-3 w-1/2 rounded-full bg-black/6" />
              <div className="mt-5 flex gap-2">
                <div className="h-7 w-24 rounded-full bg-black/6" />
                <div className="h-7 w-24 rounded-full bg-black/6" />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-4 text-[15px] text-black/60">Search stopped.</p>
      )}
    </motion.div>
  );
}
