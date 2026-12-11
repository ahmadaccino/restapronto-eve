"use client";

import { useCallback, useMemo, useReducer, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Crosshair,
  Loader2,
  MapPin,
  Send,
} from "lucide-react";

import { Page, BrandMark, Chip } from "@/components/app-shell";
import { CuisineDeck } from "@/components/cuisine-deck";
import { Progress } from "@/components/ui/progress";
import { cn } from "cn";
import {
  AREAS,
  BUDGETS,
  CUISINES,
  DIETS,
  EMPTY_FORM,
  TRAVEL,
  VIBES,
  type FormState,
  type Origin,
  type Verdict,
} from "@/lib/taste-form-data";

const STEPS = ["You", "Cuisine", "Budget", "Where"] as const;

type Action =
  | { type: "name"; name: string }
  | { type: "toggleDiet"; diet: string }
  | { type: "verdict"; cuisine: string; verdict: Verdict }
  | { type: "budget"; budget: number }
  | { type: "toggleVibe"; vibe: string }
  | { type: "origin"; origin: Origin }
  | { type: "travel"; maxMinutes: number };

function reducer(state: FormState, action: Action): FormState {
  switch (action.type) {
    case "name":
      return { ...state, name: action.name };
    case "toggleDiet":
      return {
        ...state,
        diets: state.diets.includes(action.diet)
          ? state.diets.filter((d) => d !== action.diet)
          : [...state.diets, action.diet],
      };
    case "verdict":
      return { ...state, cuisines: { ...state.cuisines, [action.cuisine]: action.verdict } };
    case "budget":
      return { ...state, budget: action.budget };
    case "toggleVibe":
      return {
        ...state,
        vibes: state.vibes.includes(action.vibe)
          ? state.vibes.filter((v) => v !== action.vibe)
          : [...state.vibes, action.vibe],
      };
    case "origin":
      return { ...state, origin: action.origin };
    case "travel":
      return { ...state, maxMinutes: action.maxMinutes };
  }
}

type Status =
  | { kind: "idle" }
  | { kind: "locating" }
  | { kind: "sending" }
  | { kind: "done"; message: string }
  | { kind: "error"; message: string };

/* ------------------------------------------------------------------ */
/* Shared looks                                                        */
/* ------------------------------------------------------------------ */

/** Every tile in the form: a rounded surface that tints when chosen. */
const tile = (active: boolean) =>
  cn(
    "flex flex-col justify-between border text-left transition-[transform,background-color,border-color,box-shadow] duration-150 ease-out select-none active:scale-[0.98]",
    active
      ? "border-primary bg-tint shadow-[0_10px_26px_-16px_rgb(249_101_27/0.8)]"
      : "border-black/10 bg-white motion-safe:hover:border-black/25",
  );

/** The little tick that appears on a chosen tile. */
function Tick({ on, className }: { on: boolean; className?: string }) {
  return (
    <span
      className={cn(
        "grid size-[18px] shrink-0 place-items-center rounded-full transition-colors duration-150",
        on ? "bg-primary text-white" : "bg-black/6 text-transparent",
        className,
      )}
    >
      <Check className="size-[11px]" strokeWidth={3.4} />
    </span>
  );
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <p className="fs-13 leading-none font-semibold tracking-[0.14em] text-black/40 uppercase">
      {children}
    </p>
  );
}

function StepTitle({ children }: { children: React.ReactNode }) {
  return (
    <h1 className="fs-52 leading-[96%] tracking-display text-balance mobile:fs-36">
      {children}
    </h1>
  );
}

function Lead({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <p className={cn("fs-18 leading-[135%] text-black/50 mobile:fs-16", className)}>
      {children}
    </p>
  );
}

const stepMotion = {
  initial: { opacity: 0, y: 10 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -10 },
  transition: { duration: 0.2, ease: [0.19, 1, 0.22, 1] as const },
};

export function TasteForm({
  groupId,
  token,
  agentBaseUrl,
}: {
  groupId: string;
  token: string | null;
  agentBaseUrl: string;
}) {
  const [state, dispatch] = useReducer(reducer, EMPTY_FORM);
  const [step, setStep] = useState(0);
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  const progress = useMemo(() => {
    const cuisineAnswers = Object.keys(state.cuisines).length;
    const fractions = [
      (state.name.trim() ? 1 : 0) * 0.4 + (state.diets.length > 0 ? 0.6 : 0),
      Math.min(1, cuisineAnswers / CUISINES.length),
      state.vibes.length > 0 ? 1 : 0.5,
      (state.origin ? 1 : 0) * 0.7 + 0.3,
    ];
    const completed = fractions.slice(0, step).reduce((sum, value) => sum + value, 0);
    return Math.min(100, Math.round(((completed + fractions[step]) / STEPS.length) * 100));
  }, [state, step]);

  const next = useCallback(() => setStep((current) => Math.min(current + 1, STEPS.length - 1)), []);
  const back = useCallback(() => setStep((current) => Math.max(current - 1, 0)), []);

  const locate = useCallback(() => {
    if (!("geolocation" in navigator)) {
      setStatus({ kind: "error", message: "This browser has no location. Pick your area instead." });
      return;
    }
    setStatus({ kind: "locating" });
    navigator.geolocation.getCurrentPosition(
      (position) => {
        dispatch({
          type: "origin",
          origin: {
            lat: Number(position.coords.latitude.toFixed(5)),
            lng: Number(position.coords.longitude.toFixed(5)),
            label: "My location",
          },
        });
        setStatus({ kind: "idle" });
      },
      () => {
        setStatus({
          kind: "error",
          message: "Location was blocked. Tap an area below — that works just as well.",
        });
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60_000 },
    );
  }, []);

  const submit = useCallback(async () => {
    if (!state.origin) {
      setStatus({ kind: "error", message: "Tap “Use my location” or pick your area first." });
      return;
    }
    setStatus({ kind: "sending" });
    try {
      const response = await fetch(`${agentBaseUrl.replace(/\/+$/, "")}/eve/v1/taste/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          groupId,
          answers: {
            name: state.name.trim(),
            diets: state.diets,
            cuisines: state.cuisines,
            budget: state.budget,
            vibes: state.vibes,
            origin: state.origin,
            maxMinutes: state.maxMinutes,
          },
        }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        count?: number;
        expected?: number;
        note?: string;
      };
      if (!response.ok) {
        setStatus({
          kind: "error",
          message:
            response.status === 404
              ? "This round already closed. Ask the bot to start another one."
              : (body.error ?? "Something went wrong. Try again."),
        });
        return;
      }
      setStatus({
        kind: "done",
        message:
          body.count !== undefined && body.expected !== undefined
            ? `${body.count} of ${body.expected} in. Sit tight — the bot posts the shortlist in the chat.`
            : "You're in. The bot posts the shortlist in the chat.",
      });
    } catch {
      setStatus({ kind: "error", message: "Could not reach the bot. Check your connection." });
    }
  }, [agentBaseUrl, groupId, state]);

  if (status.kind === "done") {
    return (
      <main className="relative isolate flex min-h-dvh flex-col justify-center bg-background px-(--gutter) py-u-48">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[60vh] bg-[radial-gradient(72%_100%_at_50%_-8%,#ffe3cc_0%,rgba(255,227,204,0)_62%)]"
        />
        <Page>
          <motion.div
            initial={{ scale: 0.94, opacity: 0, y: 12 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            transition={{ type: "spring", stiffness: 220, damping: 20 }}
            className="mx-auto w-u-560 overflow-hidden rounded-[36px] border border-black/10 bg-white p-u-48 shadow-[0_30px_70px_-40px_rgb(0_0_0/0.45)] mobile:w-u-358 mobile:rounded-[28px] mobile:p-u-28"
            data-testid="submitted"
          >
            <span className="grid size-[64px] place-items-center rounded-full bg-primary text-white">
              <Check className="size-[30px]" strokeWidth={3} />
            </span>
            <h1 className="mt-u-32 fs-60 leading-[94%] tracking-display mobile:fs-40">
              You&rsquo;re in.
            </h1>
            <p className="mt-u-16 fs-20 leading-[140%] text-black/55 mobile:fs-16">
              {status.message}
            </p>
            <div className="mt-u-48 flex items-center justify-between border-t border-black/8 pt-u-24">
              <BrandMark className="text-black" />
              <span className="fs-12 font-semibold tracking-[0.14em] text-black/40 uppercase">
                no app, no account
              </span>
            </div>
          </motion.div>
        </Page>
      </main>
    );
  }

  return (
    <main className="relative isolate flex min-h-dvh flex-col bg-background">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[46vh] bg-[radial-gradient(75%_100%_at_50%_-12%,#ffe3cc_0%,rgba(255,227,204,0)_64%)]"
      />
      <Page className="flex flex-1 flex-col px-(--gutter)">
        <div className="mx-auto flex w-u-560 flex-1 flex-col pt-u-32 pb-u-16 mobile:w-u-358 mobile:pt-u-24">
          <header className="flex items-center justify-between">
            <BrandMark className="text-black" />
            <Chip>
              <span className="font-semibold text-primary">
                {String(step + 1).padStart(2, "0")}
              </span>
              <span className="text-black/25">/</span>
              <span>0{STEPS.length}</span>
            </Chip>
          </header>

          <div className="mt-u-40 mobile:mt-u-28">
            <div className="flex items-baseline justify-between">
              <Eyebrow>{STEPS[step]}</Eyebrow>
              <span
                data-testid="progress-label"
                className="fs-13 font-semibold tabular-nums text-black/40"
              >
                {progress}%
              </span>
            </div>
            <Progress
              value={progress}
              data-testid="progress"
              className="mt-u-10 h-[6px] rounded-full bg-black/8"
            />
          </div>

          <div className="mt-u-40 flex-1 mobile:mt-u-28">
            <AnimatePresence mode="wait" initial={false}>
              {step === 0 && (
                <motion.section key="you" {...stepMotion} className="flex flex-col gap-u-36">
                  <div>
                    <StepTitle>Who&rsquo;s in?</StepTitle>
                    <Lead className="mt-u-12">Just a first name. The bot maps it to your text thread.</Lead>
                    <input
                      type="text"
                      value={state.name}
                      onChange={(event) => dispatch({ type: "name", name: event.target.value })}
                      placeholder="First name"
                      autoComplete="given-name"
                      data-testid="name-input"
                      className="mt-u-20 h-[3.75rem] w-full rounded-[20px] border border-black/10 bg-white px-[18px] fs-20 font-semibold text-black outline-none transition-[border-color,box-shadow] duration-150 placeholder:font-normal placeholder:text-black/30 focus:border-primary focus:ring-[4px] focus:ring-primary/15"
                    />
                  </div>

                  <div>
                    <h2 className="fs-34 leading-[100%] tracking-title mobile:fs-26">
                      Anything you can&rsquo;t eat?
                    </h2>
                    <Lead className="mt-u-8">
                        Hard rules. Nothing gets ranked unless a real menu dish covers it.
                      </Lead>
                    <div
                      className="mt-u-20 grid grid-cols-2 gap-u-10"
                      data-testid="diet-chips"
                    >
                      {DIETS.map((diet) => {
                        const active = state.diets.includes(diet.id);
                        return (
                          <button
                            key={diet.id}
                            type="button"
                            data-testid={`diet-${diet.id}`}
                            aria-pressed={active}
                            onClick={() => dispatch({ type: "toggleDiet", diet: diet.id })}
                            className={cn(
                              tile(active),
                              "h-[6.4rem] rounded-[22px] p-[14px]",
                            )}
                          >
                            <span className="text-[26px] leading-none">{diet.emoji}</span>
                            <span className="flex w-full items-center justify-between gap-2">
                              <span className="fs-16 leading-none font-semibold">
                                {diet.label}
                              </span>
                              <Tick on={active} />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </motion.section>
              )}

              {step === 1 && (
                <motion.section key="cuisine" {...stepMotion} className="flex flex-col gap-u-24">
                  <div>
                    <StepTitle>Swipe the menu.</StepTitle>
                    <Lead className="mt-u-12">Tap love or nope, or drag the card. Nope is a hard veto.</Lead>
                  </div>
                  <CuisineDeck
                    cuisines={CUISINES}
                    verdicts={state.cuisines}
                    onVerdict={(cuisine, verdict) =>
                      dispatch({ type: "verdict", cuisine, verdict })
                    }
                  />
                </motion.section>
              )}

              {step === 2 && (
                <motion.section
                  key="budget"
                  {...stepMotion}
                  className="flex flex-col gap-u-36"
                >
                  <div>
                    <StepTitle>Per person, how much?</StepTitle>
                    <div className="mt-u-20 grid grid-cols-4 gap-u-8" data-testid="budget-options">
                      {BUDGETS.map((budget) => {
                        const active = state.budget === budget.value;
                        return (
                          <button
                            key={budget.value}
                            type="button"
                            data-testid={`budget-${budget.value}`}
                            aria-pressed={active}
                            onClick={() => dispatch({ type: "budget", budget: budget.value })}
                            className={cn(
                              "flex h-[5.4rem] flex-col items-center justify-center gap-[6px] rounded-[20px] border text-center transition-[transform,background-color,border-color] duration-150 ease-out select-none active:scale-[0.97]",
                              active
                                ? "border-black bg-black text-white"
                                : "border-black/10 bg-white motion-safe:hover:border-black/25",
                            )}
                          >
                            <span className="fs-24 leading-none font-semibold">
                              {budget.label}
                            </span>
                            <span
                              className={cn(
                                "fs-11 leading-none",
                                active ? "text-white/60" : "text-black/40",
                              )}
                            >
                              {budget.detail}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <h2 className="fs-34 leading-[100%] tracking-title mobile:fs-26">
                      What&rsquo;s the vibe?
                    </h2>
                    <Lead className="mt-u-8">Pick as many as you like.</Lead>
                    <div className="mt-u-20 flex flex-wrap gap-u-8" data-testid="vibe-chips">
                      {VIBES.map((vibe) => {
                        const active = state.vibes.includes(vibe.id);
                        return (
                          <button
                            key={vibe.id}
                            type="button"
                            data-testid={`vibe-${vibe.id}`}
                            aria-pressed={active}
                            onClick={() => dispatch({ type: "toggleVibe", vibe: vibe.id })}
                            className={cn(
                              "flex h-[2.75rem] items-center gap-[8px] rounded-pill border px-[16px] fs-15 font-semibold transition-[transform,background-color,border-color,color] duration-150 ease-out select-none active:scale-[0.97]",
                              active
                                ? "border-primary bg-primary text-white"
                                : "border-black/10 bg-white text-black motion-safe:hover:border-black/25",
                            )}
                          >
                            <span className="text-[16px] leading-none">{vibe.emoji}</span>
                            {vibe.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </motion.section>
              )}

              {step === 3 && (
                <motion.section key="where" {...stepMotion} className="flex flex-col gap-u-36">
                  <div>
                    <StepTitle>Where are you coming from?</StepTitle>
                    <Lead className="mt-u-12">One tap. This is what makes the midpoint fair.</Lead>
                    <button
                      type="button"
                      onClick={locate}
                      data-testid="use-location"
                      className={cn(
                        "mt-u-20 flex h-[3.5rem] w-full items-center justify-center gap-[8px] rounded-[20px] border text-center fs-16 font-semibold transition-[transform,background-color,border-color] duration-150 ease-out select-none active:scale-[0.99]",
                        state.origin?.label === "My location"
                          ? "border-primary bg-tint text-black"
                          : "border-primary bg-primary text-white shadow-[0_14px_30px_-16px_rgb(249_101_27/0.9)]",
                      )}
                    >
                      {status.kind === "locating" ? (
                        <Loader2 className="size-[18px] animate-spin" />
                      ) : state.origin?.label === "My location" ? (
                        <Check className="size-[18px]" strokeWidth={3} />
                      ) : (
                        <Crosshair className="size-[18px]" />
                      )}
                      {state.origin?.label === "My location" ? "Location set" : "Use my location"}
                    </button>

                    <div className="mt-u-28 flex items-baseline justify-between">
                      <Eyebrow>Or pick your area</Eyebrow>
                    </div>
                    <div className="mt-u-12 grid grid-cols-2 gap-u-8" data-testid="area-chips">
                      {AREAS.map((area) => {
                        const active = state.origin?.label === area.label;
                        return (
                          <button
                            key={area.id}
                            type="button"
                            data-testid={`area-${area.id}`}
                            aria-pressed={active}
                            onClick={() =>
                              dispatch({
                                type: "origin",
                                origin: { lat: area.lat, lng: area.lng, label: area.label },
                              })
                            }
                            className={cn(
                              "flex h-[2.75rem] items-center gap-[6px] rounded-pill border px-[14px] fs-14 font-semibold transition-[transform,background-color,border-color] duration-150 ease-out select-none active:scale-[0.97]",
                              active
                                ? "border-primary bg-tint"
                                : "border-black/10 bg-white motion-safe:hover:border-black/25",
                            )}
                          >
                            <MapPin className="size-[13px] shrink-0 text-black/40" />
                            <span className="truncate">{area.label}</span>
                          </button>
                        );
                      })}
                    </div>
                    {state.origin && (
                      <p className="mt-u-12 flex items-center gap-[6px] fs-13 font-medium text-black/45">
                        <MapPin className="size-[12px]" />
                        {state.origin.label} · {state.origin.lat.toFixed(3)},{" "}
                        {state.origin.lng.toFixed(3)}
                      </p>
                    )}
                  </div>

                  <div>
                    <h2 className="fs-34 leading-[100%] tracking-title mobile:fs-26">
                      How far will you go?
                    </h2>
                    <Lead className="mt-u-8">One way, in minutes.</Lead>
                    <div className="mt-u-20 grid grid-cols-4 gap-u-8" data-testid="travel-options">
                      {TRAVEL.map((option) => {
                        const active = state.maxMinutes === option.value;
                        return (
                          <button
                            key={option.value}
                            type="button"
                            data-testid={`travel-${option.value}`}
                            aria-pressed={active}
                            onClick={() => dispatch({ type: "travel", maxMinutes: option.value })}
                            className={cn(
                              "flex h-[4.25rem] flex-col items-center justify-center gap-[6px] rounded-[20px] border transition-[transform,background-color,border-color] duration-150 ease-out select-none active:scale-[0.97]",
                              active
                                ? "border-black bg-black text-white"
                                : "border-black/10 bg-white motion-safe:hover:border-black/25",
                            )}
                          >
                            <span className="fs-15 leading-none font-semibold">
                              {option.label}
                            </span>
                            <span
                              className={cn(
                                "fs-11 leading-none",
                                active ? "text-white/60" : "text-black/40",
                              )}
                            >
                              {option.detail}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </motion.section>
              )}
            </AnimatePresence>
          </div>

          {status.kind === "error" && (
            <p
              className="mt-u-24 rounded-[18px] border border-accent/25 bg-[#fdeaf4] px-[16px] py-[12px] fs-15 font-semibold text-[#a3126f]"
              role="alert"
            >
              {status.message}
            </p>
          )}

          <footer className="sticky bottom-0 z-10 mt-u-40 flex items-center gap-u-10 bg-linear-to-t from-white via-white to-white/0 pt-u-24 pb-u-8">
            <button
              type="button"
              onClick={back}
              disabled={step === 0}
              aria-label="Back"
              className="grid size-[3.5rem] shrink-0 place-items-center rounded-pill border border-black/10 bg-white text-black transition-[transform,color] duration-150 ease-out select-none active:scale-[0.97] disabled:opacity-35"
            >
              <ArrowLeft className="size-[18px]" strokeWidth={2.4} />
            </button>
            {step < STEPS.length - 1 ? (
              <button
                type="button"
                onClick={next}
                data-testid="next"
                disabled={step === 0 && !state.name.trim()}
                className="flex h-[3.5rem] flex-1 items-center justify-center gap-[8px] rounded-pill bg-black fs-17 font-semibold text-white transition-[transform,opacity] duration-150 ease-out select-none active:scale-[0.99] disabled:opacity-30"
              >
                Next
                <ArrowRight className="size-[17px]" strokeWidth={2.6} />
              </button>
            ) : (
              <button
                type="button"
                onClick={submit}
                data-testid="submit"
                disabled={!state.name.trim() || status.kind === "sending"}
                className="flex h-[3.5rem] flex-1 items-center justify-center gap-[8px] rounded-pill bg-primary fs-17 font-semibold text-white shadow-[0_16px_34px_-18px_rgb(249_101_27/1)] transition-[transform,opacity] duration-150 ease-out select-none active:scale-[0.99] disabled:opacity-40"
              >
                <Send className="size-[16px]" strokeWidth={2.6} />
                {status.kind === "sending" ? "Sending…" : "Send it"}
              </button>
            )}
          </footer>

          <p className="mt-u-8 flex items-center justify-center gap-[8px] fs-11 font-medium text-black/35">
            <span className="rounded-full border border-black/10 px-[8px] py-[3px] font-semibold">
              round {token ? token.slice(-6) : groupId.slice(-6)}
            </span>
            no app, no account
          </p>
        </div>
      </Page>
    </main>
  );
}
