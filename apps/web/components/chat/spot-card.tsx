import type { Spot } from "@rp/ranker";
import { MapPin, Navigation, Star } from "lucide-react";
import { cn } from "cn";

import { directionsUrl } from "@/components/chat/types";

const TIER_STYLE: Record<Spot["tier"], string> = {
  S: "bg-black text-white",
  A: "bg-brand-soft text-black",
  B: "bg-black/8 text-black",
};

export function TravelPills({ spot }: { spot: Spot }) {
  return (
    <ul aria-label="Drive times" className="flex flex-wrap gap-1.5">
      {spot.travel.map((leg) => (
        <li key={leg.label} className="rounded-pill bg-tint px-3 py-1 text-sm font-semibold tabular-nums">
          {leg.label} · {leg.minutes} min
        </li>
      ))}
    </ul>
  );
}

export function DirectionsLink({ spot, className }: { spot: Spot; className?: string }) {
  return (
    <a
      href={directionsUrl(spot)}
      target="_blank"
      rel="noreferrer"
      aria-label={`Directions to ${spot.name}`}
      className={cn(
        "flex h-10 items-center justify-center gap-1.5 rounded-pill border border-black/10 px-4 text-sm font-semibold transition-colors hover:bg-secondary focus-visible:outline-2",
        className,
      )}
    >
      <Navigation aria-hidden className="size-4" />
      Directions
    </a>
  );
}

export function SpotCard({
  spot,
  selected,
  onShowOnMap,
}: {
  spot: Spot;
  selected: boolean;
  onShowOnMap: () => void;
}) {
  const facts = [spot.category, spot.price].filter(Boolean).join(" · ");
  return (
    <article
      data-testid="spot-card"
      className={cn(
        "flex h-full flex-col rounded-3xl border bg-white p-5 transition-[border-color,box-shadow]",
        selected ? "border-primary shadow-pill" : "border-black/8",
      )}
    >
      <div className="flex items-start gap-3">
        <span
          className={cn("grid size-9 shrink-0 place-items-center rounded-xl text-base font-bold", TIER_STYLE[spot.tier])}
          aria-label={`Number ${spot.rank}, ${spot.tier} tier`}
        >
          {spot.tier}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-lg leading-tight font-semibold tracking-pill text-balance break-words">
            {spot.rank}. {spot.name}
          </h3>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-black/60">
            {facts}
            {spot.rating && (
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Star aria-hidden className="size-3.5 fill-primary text-primary" />
                <span className="sr-only">Rated</span>
                {spot.rating}
              </span>
            )}
          </p>
        </div>
      </div>

      <div className="mt-4">
        <TravelPills spot={spot} />
      </div>
      <p className="mt-3 text-[15px] leading-snug">{spot.whyItFits}</p>
      {spot.vibeNote && <p className="mt-1.5 text-[15px] leading-snug text-black/60">{spot.vibeNote}</p>}
      {spot.travel.length > 1 && <p className="mt-1.5 text-sm text-black/60">{spot.fairnessNote}.</p>}
      {spot.caution && <p className="mt-2 text-sm font-medium text-[#a63c06]">{spot.caution}</p>}
      {spot.highlights && (
        <ul aria-label="Highlights" className="mt-3 flex flex-wrap gap-1.5">
          {spot.highlights.map((highlight) => (
            <li key={highlight} className="rounded-pill border border-black/10 px-2.5 py-0.5 text-[13px] text-black/60">
              {highlight}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-auto pt-4">
        <p className="mb-3 text-sm text-black/60">
          {spot.address}
          {spot.website && (
            <>
              {" · "}
              <a
                href={spot.website}
                target="_blank"
                rel="noreferrer"
                aria-label={`${spot.name} website`}
                className="underline underline-offset-3 hover:text-black"
              >
                Website
              </a>
            </>
          )}
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onShowOnMap}
            aria-label={`Show ${spot.name} on map`}
            className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-pill bg-brand-soft px-3 text-sm font-semibold whitespace-nowrap transition-colors hover:bg-[#ffd3b0] focus-visible:outline-2"
          >
            <MapPin aria-hidden className="size-4" />
            Show on map
          </button>
          <DirectionsLink spot={spot} className="flex-1 px-3" />
        </div>
      </div>
    </article>
  );
}
