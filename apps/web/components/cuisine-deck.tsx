"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion, useMotionValue, useTransform } from "motion/react";
import { Heart, ThumbsUp, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Verdict } from "@/lib/taste-form-data";

export interface CuisineCard {
  readonly id: string;
  readonly label: string;
  readonly emoji: string;
  readonly gradient: string;
}

/**
 * One card at a time, three verdicts.
 *
 * Dragging past ~110px commits love (right) or nope (left); the buttons do the
 * same thing for anyone who would rather tap. A verdict can be changed by
 * stepping back to the card, which is why the deck keeps a position instead of
 * removing cards outright.
 */
export function CuisineDeck({
  cuisines,
  verdicts,
  onVerdict,
}: {
  cuisines: readonly CuisineCard[];
  verdicts: Record<string, Verdict>;
  onVerdict: (cuisine: string, verdict: Verdict) => void;
}) {
  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState(0);
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-220, 0, 220], [-12, 0, 12]);
  const loveOpacity = useTransform(x, [30, 140], [0, 1]);
  const nopeOpacity = useTransform(x, [-140, -30], [1, 0]);

  const answered = useMemo(
    () => cuisines.filter((cuisine) => verdicts[cuisine.id] !== undefined).length,
    [cuisines, verdicts],
  );

  const card = cuisines[index];
  const done = index >= cuisines.length;

  function commit(verdict: Verdict) {
    if (!card) return;
    onVerdict(card.id, verdict);
    setDirection(verdict === "nope" ? -1 : 1);
    x.set(0);
    setIndex((current) => current + 1);
  }

  if (done) {
    const loved = cuisines.filter((c) => verdicts[c.id] === "love");
    const noped = cuisines.filter((c) => verdicts[c.id] === "nope");
    return (
      <div className="rounded-3xl border border-border bg-card p-6" data-testid="deck-summary">
        <p className="text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">
          {cuisines.length} cuisines rated
        </p>
        <p className="mt-3 text-2xl leading-tight font-black tracking-tight">
          {loved.length > 0 ? loved.map((c) => c.emoji).join(" ") : "Nothing you love"}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          {noped.length > 0
            ? `Hard no: ${noped.map((c) => c.label).join(", ")}`
            : "No hard nos. Easy guest."}
        </p>
        <Button
          type="button"
          variant="outline"
          className="mt-4 h-10 rounded-full"
          onClick={() => {
            setIndex(0);
            x.set(0);
          }}
        >
          Review the deck
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between text-xs font-semibold tracking-[0.14em] uppercase">
        <span className="text-muted-foreground">
          {index + 1} / {cuisines.length}
        </span>
        <span>
          {answered} rated
        </span>
      </div>

      <div className="relative h-[19rem]" data-testid="cuisine-deck">
        <AnimatePresence initial={false} custom={direction} mode="popLayout">
          <motion.div
            key={card.id}
            custom={direction}
            drag="x"
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.5}
            style={{ x, rotate }}
            initial={{ scale: 0.94, opacity: 0, y: 12 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ x: direction * 320, opacity: 0, transition: { duration: 0.22 } }}
            transition={{ type: "spring", stiffness: 260, damping: 24 }}
            onDragEnd={(_, info) => {
              if (info.offset.x > 110) commit("love");
              else if (info.offset.x < -110) commit("nope");
            }}
            className={cn(
              "absolute inset-0 flex cursor-grab flex-col justify-between overflow-hidden rounded-[2rem] bg-gradient-to-br p-6 text-white shadow-xl active:cursor-grabbing",
              card.gradient,
            )}
          >
            <motion.span
              style={{ opacity: loveOpacity }}
              className="absolute top-5 left-5 rotate-[-8deg] rounded-xl border-4 border-white px-3 py-1 text-2xl font-black tracking-widest uppercase"
            >
              love
            </motion.span>
            <motion.span
              style={{ opacity: nopeOpacity }}
              className="absolute top-5 right-5 rotate-[8deg] rounded-xl border-4 border-white px-3 py-1 text-2xl font-black tracking-widest uppercase"
            >
              nope
            </motion.span>

            <span className="text-6xl drop-shadow-lg">{card.emoji}</span>
            <div>
              <p className="text-[2.4rem] leading-none font-black tracking-tight">{card.label}</p>
              <p className="mt-2 text-sm text-white/70">Drag right for love, left for nope.</p>
            </div>
          </motion.div>
        </AnimatePresence>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => commit("nope")}
          data-testid="verdict-nope"
          className="h-14 rounded-2xl border-2 text-base font-bold"
        >
          <X data-icon="inline-start" />
          Nope
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={() => commit("fine")}
          data-testid="verdict-fine"
          className="h-14 rounded-2xl text-base font-bold"
        >
          <ThumbsUp data-icon="inline-start" />
          Fine
        </Button>
        <Button
          type="button"
          onClick={() => commit("love")}
          data-testid="verdict-love"
          className="h-14 rounded-2xl text-base font-bold"
        >
          <Heart data-icon="inline-start" />
          Love
        </Button>
      </div>
    </div>
  );
}
