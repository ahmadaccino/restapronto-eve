"use client";

import * as React from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { MotionConfig } from "motion/react";
import { SquarePen } from "lucide-react";
import Link from "next/link";
import { cn } from "cn";

import { BrandMark } from "@/components/app-shell";
import { Composer } from "@/components/chat/composer";
import { MapView } from "@/components/chat/map-view";
import { MessageTurn } from "@/components/chat/message-turn";
import { finishedResult, type ChatMessage } from "@/components/chat/types";
import { Welcome } from "@/components/chat/welcome";

const transport = new DefaultChatTransport<ChatMessage>({ api: "/api/chat" });

/** A question and everything that answered it. */
function toTurns(messages: ChatMessage[]): ChatMessage[][] {
  const turns: ChatMessage[][] = [];
  for (const message of messages) {
    if (message.role === "user" || turns.length === 0) turns.push([message]);
    else turns[turns.length - 1].push(message);
  }
  return turns;
}

function friendlyError(error: Error): string {
  try {
    const body = JSON.parse(error.message) as { error?: string };
    if (body.error) return body.error.charAt(0).toUpperCase() + body.error.slice(1);
  } catch {
    // Not one of our JSON replies.
  }
  return "That didn’t go through.";
}

export function ChatApp() {
  const { messages, sendMessage, setMessages, regenerate, stop, status, error, clearError } =
    useChat<ChatMessage>({ transport });
  const [mapOpen, setMapOpen] = React.useState(false);
  /** Which search the map shows. Null follows the newest one. */
  const [pinnedSearch, setPinnedSearch] = React.useState<string | null>(null);
  const [selectedSpot, setSelectedSpot] = React.useState<string | null>(null);

  const busy = status === "submitted" || status === "streaming";
  const turns = toTurns(messages);
  const searches = messages.flatMap((message) =>
    message.parts.flatMap((part) => {
      const result = part.type === "tool-findSpotsBetween" ? finishedResult(part) : undefined;
      return result && result.spots.length > 0 && part.type === "tool-findSpotsBetween"
        ? [{ id: part.toolCallId, result }]
        : [];
    }),
  );
  const shown = searches.find((search) => search.id === pinnedSearch) ?? searches.at(-1);

  const send = (text: string) => {
    clearError();
    setPinnedSearch(null);
    setSelectedSpot(null);
    void sendMessage({ text });
  };

  const openMap = (searchId: string, spotId: string | null) => {
    setPinnedSearch(searchId);
    setSelectedSpot(spotId);
    setMapOpen(true);
  };

  const startOver = () => {
    void stop();
    clearError();
    setMessages([]);
    setMapOpen(false);
    setPinnedSearch(null);
    setSelectedSpot(null);
  };

  const lastTurn = React.useRef<HTMLDivElement>(null);
  const turnCount = turns.length;
  React.useEffect(() => {
    // Each question goes to the top, so its answer grows into view below it.
    if (turnCount > 0) lastTurn.current?.scrollIntoView({ block: "start" });
  }, [turnCount]);

  const empty = messages.length === 0;
  const latest = searches.at(-1);

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative flex h-dvh overflow-hidden bg-white">
        <div
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-x-0 -top-1/4 h-full bg-(image:--gradient-hero-aura) blur-3xl transition-opacity duration-700",
            empty ? "opacity-30" : "opacity-10",
          )}
        />

        <main className="relative flex min-w-0 flex-1 flex-col">
          <header className="flex h-16 shrink-0 items-center justify-between px-5 sm:px-6">
            <Link href="/" aria-label="Restapronto home" className="rounded-md py-3 focus-visible:outline-2">
              <BrandMark />
            </Link>
            {!empty && (
              <button
                type="button"
                onClick={startOver}
                className="flex h-10 items-center gap-2 rounded-pill border border-black/10 bg-white px-4 text-sm font-semibold tracking-pill transition-colors hover:bg-secondary focus-visible:outline-2"
              >
                <SquarePen aria-hidden className="size-4" />
                New search
              </button>
            )}
          </header>

          {empty ? (
            <Welcome onPick={send} />
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain [container-type:size]">
              <div className="mx-auto w-full max-w-3xl px-4 sm:px-6">
                {turns.map((turn, index) => {
                  const last = index === turns.length - 1;
                  return (
                    <div
                      key={turn[0].id}
                      ref={last ? lastTurn : undefined}
                      className={cn("flex flex-col gap-5 pt-2 pb-8", last && "min-h-[100cqh]")}
                    >
                      <MessageTurn
                        messages={turn}
                        live={last && busy}
                        selectedSpot={mapOpen ? selectedSpot : null}
                        onOpenMap={openMap}
                      />
                      {last && error && (
                        <div
                          role="alert"
                          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-black/10 bg-white p-4 text-[15px]"
                        >
                          {friendlyError(error)}
                          <button
                            type="button"
                            onClick={() => void regenerate()}
                            className="h-10 rounded-pill bg-black px-4 text-sm font-semibold text-white focus-visible:outline-2"
                          >
                            Try again
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <Composer busy={busy} followUp={!empty} onSend={send} onStop={() => void stop()} />
          <p role="status" className="sr-only">
            {busy ? "Looking for spots" : latest ? `${latest.result.spots.length} spots found` : ""}
          </p>
        </main>

        <MapView
          open={mapOpen && shown !== undefined}
          searchId={shown?.id}
          result={shown?.result}
          selectedSpot={selectedSpot}
          onSelect={setSelectedSpot}
          onClose={() => setMapOpen(false)}
        />
      </div>
    </MotionConfig>
  );
}
