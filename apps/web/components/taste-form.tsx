"use client";

import { useCallback, useMemo, useReducer, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, Check, Crosshair, Loader2, MapPin, Send, Utensils } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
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
import { CuisineDeck } from "@/components/cuisine-deck";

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
      <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-5 py-10">
        <motion.div
          initial={{ scale: 0.92, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 220, damping: 18 }}
          className="rounded-[2rem] bg-foreground p-8 text-background shadow-2xl"
          data-testid="submitted"
        >
          <div className="mb-6 grid size-14 place-items-center rounded-full bg-brand text-brand-foreground">
            <Check className="size-7" strokeWidth={3} />
          </div>
          <h1 className="text-3xl leading-tight font-black tracking-tight">You&rsquo;re in.</h1>
          <p className="mt-3 text-base leading-relaxed text-background/70">{status.message}</p>
          <div className="mt-8 flex items-center gap-2 text-xs font-semibold tracking-wide text-background/50 uppercase">
            <Utensils className="size-3.5" />
            restapronto
          </div>
        </motion.div>
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 pt-5 pb-8">
      <header className="mb-5">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="grid size-8 place-items-center rounded-full bg-brand text-brand-foreground">
              <Utensils className="size-3.5" strokeWidth={2.5} />
            </span>
            <span className="text-sm font-black tracking-tight lowercase">restapronto</span>
          </div>
          <span className="text-[11px] font-semibold text-muted-foreground">
            Step {step + 1}/{STEPS.length}
          </span>
        </div>
        <div className="mb-3 flex items-center justify-between text-[11px] font-semibold tracking-[0.12em] uppercase">
          <span className="text-foreground">{STEPS[step]}</span>
          <span data-testid="progress-label" className="text-muted-foreground">
            {progress}%
          </span>
        </div>
        <Progress value={progress} className="h-1.5" data-testid="progress" />
        <div className="mt-3 flex gap-1.5">
          {STEPS.map((label, index) => (
            <span
              key={label}
              className={cn(
                "h-1 flex-1 rounded-full transition-colors",
                index <= step ? "bg-brand" : "bg-border",
              )}
            />
          ))}
        </div>
      </header>

      <div className="flex-1">
        <AnimatePresence mode="wait" initial={false}>
          {step === 0 && (
            <motion.section
              key="you"
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -24 }}
              transition={{ duration: 0.22, ease: "easeOut" }}
              className="flex flex-col gap-6"
            >
              <div>
                <h1 className="text-[2rem] leading-[1.02] font-black tracking-tight">
                  Who&rsquo;s in?
                </h1>
                <p className="mt-1 text-sm text-muted-foreground">
                  Just a first name. The bot maps it to your text thread.
                </p>
                <input
                  type="text"
                  value={state.name}
                  onChange={(event) => dispatch({ type: "name", name: event.target.value })}
                  placeholder="First name"
                  autoComplete="given-name"
                  data-testid="name-input"
                  className="mt-3 h-12 w-full rounded-2xl border border-border bg-card px-4 text-base font-semibold outline-none placeholder:font-normal placeholder:text-muted-foreground focus:border-foreground"
                />
              </div>

              <Separator />

              <div>
                <h2 className="text-[1.6rem] leading-[1.05] font-black tracking-tight">
                  Anything you can&rsquo;t eat?
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Hard rules. Nothing gets ranked unless a real menu dish covers it.
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2.5" data-testid="diet-chips">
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
                          "flex h-[5.5rem] flex-col justify-between rounded-2xl border p-3 text-left transition-all active:scale-[0.98]",
                          active
                            ? "border-brand bg-brand-soft shadow-sm"
                            : "border-border bg-card hover:border-foreground/30",
                        )}
                      >
                        <span className="text-xl">{diet.emoji}</span>
                        <span className="text-sm leading-tight font-bold">{diet.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </motion.section>
          )}

          {step === 1 && (
            <motion.section
              key="cuisine"
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -24 }}
              transition={{ duration: 0.22, ease: "easeOut" }}
              className="flex flex-col gap-4"
            >
              <div>
                <h1 className="text-[2rem] leading-[1.02] font-black tracking-tight">
                  Swipe the menu.
                </h1>
                <p className="mt-1 text-sm text-muted-foreground">
                  Tap love or nope, or drag the card. Nope is a hard veto.
                </p>
              </div>
              <CuisineDeck
                cuisines={CUISINES}
                verdicts={state.cuisines}
                onVerdict={(cuisine, verdict) => dispatch({ type: "verdict", cuisine, verdict })}
              />
            </motion.section>
          )}

          {step === 2 && (
            <motion.section
              key="budget"
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -24 }}
              transition={{ duration: 0.22, ease: "easeOut" }}
              className="flex flex-col gap-6"
            >
              <div>
                <h1 className="text-[2rem] leading-[1.02] font-black tracking-tight">
                  Per person, how much?
                </h1>
                <div className="mt-3 grid grid-cols-4 gap-2" data-testid="budget-options">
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
                          "flex h-20 flex-col items-center justify-center gap-1 rounded-2xl border transition-all active:scale-[0.97]",
                          active
                            ? "border-foreground bg-foreground text-background shadow-sm"
                            : "border-border bg-card hover:border-foreground/30",
                        )}
                      >
                        <span className="text-lg font-black">{budget.label}</span>
                        <span
                          className={cn(
                            "text-[10px] font-medium",
                            active ? "text-background/70" : "text-muted-foreground",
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
                <h2 className="text-[1.6rem] leading-[1.05] font-black tracking-tight">
                  What&rsquo;s the vibe?
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">Pick as many as you like.</p>
                <div className="mt-3 flex flex-wrap gap-2" data-testid="vibe-chips">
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
                          "flex h-11 items-center gap-2 rounded-full border px-4 text-sm font-bold transition-all active:scale-[0.97]",
                          active
                            ? "border-brand bg-brand-soft"
                            : "border-border bg-card hover:bg-muted",
                        )}
                      >
                        <span>{vibe.emoji}</span>
                        {vibe.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </motion.section>
          )}

          {step === 3 && (
            <motion.section
              key="where"
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -24 }}
              transition={{ duration: 0.22, ease: "easeOut" }}
              className="flex flex-col gap-6"
            >
              <div>
                <h1 className="text-[2rem] leading-[1.02] font-black tracking-tight">
                  Where are you coming from?
                </h1>
                <p className="mt-1 text-sm text-muted-foreground">
                  One tap. This is what makes the midpoint fair.
                </p>
                <button
                  type="button"
                  onClick={locate}
                  data-testid="use-location"
                  className={cn(
                    "mt-3 flex h-14 w-full items-center justify-center gap-2 rounded-2xl border text-base font-bold transition-all active:scale-[0.99]",
                    state.origin?.label === "My location"
                      ? "border-brand bg-brand-soft"
                      : "border-foreground bg-foreground text-background",
                  )}
                >
                  {status.kind === "locating" ? (
                    <Loader2 className="size-5 animate-spin" />
                  ) : (
                    <Crosshair className="size-5" />
                  )}
                  {state.origin?.label === "My location" ? "Location set" : "Use my location"}
                </button>

                <p className="mt-4 mb-2 text-[11px] font-bold tracking-[0.12em] text-muted-foreground uppercase">
                  Or pick your area
                </p>
                <div className="grid grid-cols-2 gap-2" data-testid="area-chips">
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
                          "flex h-11 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold transition-all active:scale-[0.97]",
                          active ? "border-brand bg-brand-soft" : "border-border bg-card",
                        )}
                      >
                        <MapPin className="size-3.5 shrink-0 text-muted-foreground" />
                        <span className="truncate">{area.label}</span>
                      </button>
                    );
                  })}
                </div>
                {state.origin && (
                  <p className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                    <MapPin className="size-3" />
                    {state.origin.label} · {state.origin.lat.toFixed(3)}, {state.origin.lng.toFixed(3)}
                  </p>
                )}
              </div>

              <div>
                <h2 className="text-[1.6rem] leading-[1.05] font-black tracking-tight">
                  How far will you go?
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">One way, in minutes.</p>
                <div className="mt-3 grid grid-cols-4 gap-2" data-testid="travel-options">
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
                          "flex h-16 flex-col items-center justify-center rounded-2xl border transition-all active:scale-[0.97]",
                          active
                            ? "border-foreground bg-foreground text-background"
                            : "border-border bg-card hover:border-foreground/30",
                        )}
                      >
                        <span className="text-sm font-black">{option.label}</span>
                        <span
                          className={cn(
                            "text-[10px]",
                            active ? "text-background/70" : "text-muted-foreground",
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
          className="mt-4 rounded-2xl bg-destructive/10 px-4 py-3 text-sm font-semibold text-destructive"
          role="alert"
        >
          {status.message}
        </p>
      )}

      <footer className="mt-6 flex items-center gap-3">
        <Button
          type="button"
          variant="outline"
          onClick={back}
          disabled={step === 0}
          className="h-12 rounded-full px-4"
          aria-label="Back"
        >
          <ArrowLeft />
        </Button>
        {step < STEPS.length - 1 ? (
          <Button
            type="button"
            onClick={next}
            data-testid="next"
            disabled={step === 0 && !state.name.trim()}
            className="h-12 flex-1 rounded-full bg-foreground text-base font-bold text-background"
          >
            Next
          </Button>
        ) : (
          <Button
            type="button"
            onClick={submit}
            data-testid="submit"
            disabled={!state.name.trim() || status.kind === "sending"}
            className="h-12 flex-1 rounded-full bg-brand text-base font-bold text-brand-foreground hover:bg-brand/90"
          >
            <Send data-icon="inline-start" />
            {status.kind === "sending" ? "Sending…" : "Send it"}
          </Button>
        )}
      </footer>
      <p className="mt-3 flex items-center justify-center gap-1.5 text-[10px] font-medium text-muted-foreground/70">
        <Badge variant="outline" className="rounded-full px-2 py-0 text-[10px] font-semibold">
          round {token ? token.slice(-6) : groupId.slice(-6)}
        </Badge>
        no app, no account
      </p>
    </main>
  );
}
