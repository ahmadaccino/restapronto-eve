"use client";

import type { FindSpotsResult } from "@rp/ranker";
import { Map as MapIcon, MapPin } from "lucide-react";
import { motion } from "motion/react";

import { SpotCard } from "@/components/chat/spot-card";
import { originLabel } from "@/components/chat/types";

const EASE_OUT = [0.215, 0.61, 0.355, 1] as const;

export function SpotResults({
  result,
  selectedSpot,
  onOpenMap,
}: {
  result: FindSpotsResult;
  selectedSpot: string | null;
  onOpenMap: (spotId: string | null) => void;
}) {
  const { spots, origins, midpoint, note } = result;
  const count = `${spots.length} ${spots.length === 1 ? "spot" : "spots"}`;

  return (
    <section aria-label={`${result.query}, ${count}`} className="@container flex flex-col gap-4" data-testid="spot-results">
      <div className="flex flex-wrap items-center gap-2">
        {origins.map((origin) => (
          <Pill key={origin.label + origin.query}>{originLabel(origin)}</Pill>
        ))}
        {origins.length > 1 && midpoint.label && (
          <Pill>
            <MapPin aria-hidden className="size-3.5 text-primary" />
            Middle: {midpoint.label}
          </Pill>
        )}
        {spots.length > 0 && (
          <button
            type="button"
            onClick={() => onOpenMap(null)}
            className="flex h-11 w-full items-center justify-center gap-2 @md:ml-auto @md:w-auto rounded-pill bg-black px-5 text-[15px] font-semibold tracking-pill text-white transition-colors hover:bg-black/80 focus-visible:outline-2"
          >
            <MapIcon aria-hidden className="size-4" />
            Open map
            <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs tabular-nums">{count}</span>
          </button>
        )}
      </div>

      {note && <p className="text-[15px] text-black/60">{note}</p>}

      <ul className="grid gap-3 @xl:grid-cols-2">
        {spots.map((spot, index) => (
          <motion.li
            key={spot.id}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: index * 0.05, ease: EASE_OUT }}
          >
            <SpotCard spot={spot} selected={spot.id === selectedSpot} onShowOnMap={() => onOpenMap(spot.id)} />
          </motion.li>
        ))}
      </ul>
    </section>
  );
}

function Pill({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex h-9 items-center gap-1.5 rounded-pill border border-black/10 bg-white px-3.5 text-sm font-medium text-black/70">
      {children}
    </span>
  );
}
