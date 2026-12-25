"use client";

import * as React from "react";
import type { FindSpotsResult, Spot } from "@rp/ranker";
import { ExternalLink, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import dynamic from "next/dynamic";
import { Dialog } from "radix-ui";
import { cn } from "cn";

import { DirectionsLink, TravelPills } from "@/components/chat/spot-card";
import { useMediaQuery } from "@/components/chat/use-media-query";

/** The map needs a browser, and is only downloaded once someone opens it. */
const SpotMap = dynamic(() => import("@/components/chat/spot-map"), {
  ssr: false,
  loading: () => <div className="size-full animate-pulse bg-black/4 motion-reduce:animate-none" />,
});

const SHEET = { duration: 0.45, ease: [0.32, 0.72, 0, 1] } as const;

interface MapViewProps {
  open: boolean;
  searchId?: string;
  result?: FindSpotsResult;
  selectedSpot: string | null;
  onSelect: (spotId: string | null) => void;
  onClose: () => void;
}

/** A panel beside the chat on wide screens, a full-screen sheet on small ones. */
export function MapView(props: MapViewProps) {
  const wide = useMediaQuery("(min-width: 1024px)");
  return wide ? <SidePanel {...props} /> : <Sheet {...props} />;
}

function SidePanel({ open, searchId, result, selectedSpot, onSelect, onClose }: MapViewProps) {
  const spot = result?.spots.find((entry) => entry.id === selectedSpot);
  const close = React.useEffectEvent(onClose);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => event.key === "Escape" && close();
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  return (
    <AnimatePresence>
      {open && result && (
        <motion.aside
          key="map-panel"
          aria-label="Map of spots"
          data-testid="map-panel"
          initial={{ width: 0 }}
          animate={{ width: "52vw" }}
          exit={{ width: 0 }}
          transition={SHEET}
          className="relative shrink-0 overflow-hidden"
        >
          {/* A fixed inner width: the panel uncovers the map instead of resizing it. */}
          <div className="h-full w-[52vw] p-3 pl-0">
            <div className="relative isolate h-full overflow-hidden rounded-3xl border border-black/10">
              <SpotMap
                key={searchId}
                result={result}
                selectedSpot={selectedSpot}
                onSelect={onSelect}
                bottomInset={spot ? 210 : 60}
                creditCorner="bottom-right"
              />
              <CloseButton onClick={onClose} />
              <AnimatePresence mode="popLayout">
                {spot && (
                  <motion.div
                    key={spot.id}
                    initial={{ opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.25 }}
                    className="absolute bottom-7 left-4 z-[1000] w-[min(380px,calc(100%-2rem))]"
                  >
                    <DetailCard spot={spot} active />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

function Sheet({ open, searchId, result, selectedSpot, onSelect, onClose }: MapViewProps) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <AnimatePresence>
        {open && result && (
          <Dialog.Portal forceMount>
            <Dialog.Content forceMount asChild aria-describedby={undefined}>
              <motion.div
                data-testid="map-panel"
                initial={{ y: "100%" }}
                animate={{ y: 0 }}
                exit={{ y: "100%" }}
                transition={SHEET}
                className="fixed inset-0 z-50 overflow-hidden bg-white outline-none"
              >
                <Dialog.Title className="sr-only">Map of spots</Dialog.Title>
                <div className="isolate size-full">
                  <SpotMap
                    key={searchId}
                    result={result}
                    selectedSpot={selectedSpot}
                    onSelect={onSelect}
                    bottomInset={230}
                    creditCorner="top-left"
                  />
                </div>
                <CloseButton onClick={onClose} />
                <Carousel spots={result.spots} selectedSpot={selectedSpot} onSelect={onSelect} />
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}

function Carousel({
  spots,
  selectedSpot,
  onSelect,
}: {
  spots: Spot[];
  selectedSpot: string | null;
  onSelect: (spotId: string) => void;
}) {
  const track = React.useRef<HTMLUListElement>(null);
  const swiped = React.useRef(false);

  React.useEffect(() => {
    const index = spots.findIndex((spot) => spot.id === selectedSpot);
    const list = track.current;
    const card = list?.children[index] as HTMLElement | undefined;
    if (!list || !card) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    list.scrollTo({
      left: card.offsetLeft - (list.clientWidth - card.clientWidth) / 2,
      behavior: reduced ? "auto" : "smooth",
    });
  }, [selectedSpot, spots]);

  /** Only a finger picks a spot by scrolling; our own scrolling must not. */
  const onScrollEnd = () => {
    const list = track.current;
    if (!list || !swiped.current) return;
    swiped.current = false;
    const middle = list.scrollLeft + list.clientWidth / 2;
    const cards = [...list.children] as HTMLElement[];
    const offset = (card: HTMLElement) => Math.abs(card.offsetLeft + card.clientWidth / 2 - middle);
    const nearest = cards.reduce((best, card) => (offset(card) < offset(best) ? card : best), cards[0]);
    const spot = spots[cards.indexOf(nearest)];
    if (spot) onSelect(spot.id);
  };

  return (
    <ul
      ref={track}
      aria-label="Spots on the map"
      onTouchMove={() => {
        swiped.current = true;
      }}
      onScrollEnd={onScrollEnd}
      className="absolute inset-x-0 bottom-0 z-[1000] flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pt-2 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
    >
      {spots.map((spot) => (
        <li key={spot.id} className="w-[86%] max-w-[380px] shrink-0 snap-center">
          <DetailCard spot={spot} active={spot.id === selectedSpot} onFocus={() => onSelect(spot.id)} />
        </li>
      ))}
    </ul>
  );
}

function DetailCard({ spot, active, onFocus }: { spot: Spot; active: boolean; onFocus?: () => void }) {
  return (
    <div
      data-testid={active ? "active-spot" : undefined}
      onClick={onFocus}
      className={cn(
        "rounded-3xl border bg-white p-4 shadow-[0_8px_30px_rgb(0_0_0/0.14)] transition-colors",
        active ? "border-primary" : "border-black/10",
      )}
    >
      <h3 className="truncate text-base leading-tight font-semibold tracking-pill">
        {spot.rank}. {spot.name}
      </h3>
      <p className="mt-1 mb-3 truncate text-sm text-black/60">{spot.address}</p>
      <TravelPills spot={spot} />
      <div className="mt-3 flex gap-2">
        <DirectionsLink spot={spot} className="flex-1 px-3" />
        <a
          href={spot.mapsUrl}
          target="_blank"
          rel="noreferrer"
          aria-label={`${spot.name} on Google Maps`}
          className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-pill border border-black/10 px-3 text-sm font-semibold whitespace-nowrap transition-colors hover:bg-secondary focus-visible:outline-2"
        >
          <ExternalLink aria-hidden className="size-4" />
          Google Maps
        </a>
      </div>
    </div>
  );
}

function CloseButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="absolute top-4 right-4 z-[1000] flex h-11 items-center gap-1.5 rounded-pill bg-white px-4 text-sm font-semibold shadow-[0_4px_18px_rgb(0_0_0/0.16)] transition-colors hover:bg-secondary focus-visible:outline-2"
    >
      <X aria-hidden className="size-4" />
      Close map
    </button>
  );
}
