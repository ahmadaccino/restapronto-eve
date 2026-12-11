"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion, useMotionValue, useTransform } from "motion/react";
import { Heart, ThumbsUp, X } from "lucide-react";

import { cn } from "cn";
import type { Tone, Verdict } from "@/lib/taste-form-data";

export interface CuisineCard {
  readonly id: string;
  readonly label: string;
  readonly emoji: string;
  readonly tone: Tone;
}

/** The card wears one of the three band themes, so the deck matches the page. */
const toneClass: Record<Tone, string> = {
  dark: "theme-dark",
  hot: "theme-hot",
  warm: "theme-warm",
};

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
  const rotate = useTransform(x, [-220, 0, 220], [-10, 0, 10]);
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
      <div
        className="theme-warm rounded-[28px] p-u-32 mobile:p-u-24"
        data-testid="deck-summary"
      >
        <p className="fs-13 font-semibold tracking-[0.14em] text-(color:--sk-muted) uppercase">
          {cuisines.length} cuisines rated
        </p>
        <p className="mt-u-16 fs-48 leading-none tracking-display mobile:fs-36">
          {loved.length > 0 ? loved.map((c) => c.emoji).join(" ") : "Nothing you love"}
        </p>
        <p className="mt-u-12 fs-16 leading-[135%] text-(color:--sk-muted)">
          {noped.length > 0
            ? `Hard no: ${noped.map((c) => c.label).join(", ")}`
            : "No hard nos. Easy guest."}
        </p>
        <button
          type="button"
          onClick={() => {
            setIndex(0);
            x.set(0);
          }}
          className="mt-u-20 flex h-[2.75rem] items-center rounded-pill border border-black bg-transparent px-[20px] fs-15 font-semibold transition-transform duration-150 ease-out select-none active:scale-[0.97]"
        >
          Review the deck
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-u-16">
      <div className="flex items-center justify-between fs-13 font-semibold tracking-[0.14em] uppercase">
        <span className="text-black/40">
          {index + 1} <span className="text-black/25">/ {cuisines.length}</span>
        </span>
        <span className="text-black/40">{answered} rated</span>
      </div>

      <div className="relative h-[19rem] mobile:h-[17.5rem]" data-testid="cuisine-deck">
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
            /*
             * The exit cannot animate `x`: it is one motion value shared by
             * every card, so flying the old card out would drag the next one
             * off-centre with it. It settles in place instead, and `x` is
             * already back at 0 for the card that follows.
             */
            exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.2, ease: "easeOut" } }}
            transition={{ type: "spring", stiffness: 260, damping: 24 }}
            onDragEnd={(_, info) => {
              if (info.offset.x > 110) commit("love");
              else if (info.offset.x < -110) commit("nope");
            }}
            className={cn(
              "absolute inset-0 flex cursor-grab flex-col justify-between overflow-hidden rounded-[32px] p-u-32 active:cursor-grabbing mobile:rounded-[28px] mobile:p-u-24",
              "shadow-[0_30px_60px_-32px_rgb(0_0_0/0.45)]",
              toneClass[card.tone],
            )}
          >
            <motion.span
              style={{ opacity: loveOpacity }}
              className="absolute top-[18px] left-[18px] rotate-[-7deg] rounded-[12px] border-[3px] border-current px-[10px] py-[4px] fs-24 leading-none font-semibold tracking-[0.08em] uppercase"
            >
              love
            </motion.span>
            <motion.span
              style={{ opacity: nopeOpacity }}
              className="absolute top-[18px] right-[18px] rotate-[7deg] rounded-[12px] border-[3px] border-current px-[10px] py-[4px] fs-24 leading-none font-semibold tracking-[0.08em] uppercase"
            >
              nope
            </motion.span>

            <span className="text-[64px] leading-none drop-shadow-sm mobile:text-[56px]">{card.emoji}</span>
            <div>
              <p className="fs-44 leading-none font-semibold tracking-title mobile:fs-32">
                {card.label}
              </p>
              <p className="mt-u-12 fs-15 text-(color:--sk-muted)">
                Drag right for love, left for nope.
              </p>
            </div>
          </motion.div>
        </AnimatePresence>
      </div>

      <div className="grid grid-cols-3 gap-u-8">
        <button
          type="button"
          onClick={() => commit("nope")}
          data-testid="verdict-nope"
          className="flex h-[3.25rem] items-center justify-center gap-[6px] rounded-pill border border-black/12 bg-white fs-15 font-semibold transition-transform duration-150 ease-out select-none active:scale-[0.97]"
        >
          <X className="size-[15px]" strokeWidth={2.6} />
          Nope
        </button>
        <button
          type="button"
          onClick={() => commit("fine")}
          data-testid="verdict-fine"
          className="flex h-[3.25rem] items-center justify-center gap-[6px] rounded-pill border border-transparent bg-secondary fs-15 font-semibold transition-transform duration-150 ease-out select-none active:scale-[0.97]"
        >
          <ThumbsUp className="size-[15px]" strokeWidth={2.4} />
          Fine
        </button>
        <button
          type="button"
          onClick={() => commit("love")}
          data-testid="verdict-love"
          className="flex h-[3.25rem] items-center justify-center gap-[6px] rounded-pill border border-primary bg-primary fs-15 font-semibold text-white transition-transform duration-150 ease-out select-none active:scale-[0.97]"
        >
          <Heart className="size-[15px]" strokeWidth={2.6} />
          Love
        </button>
      </div>
    </div>
  );
}
