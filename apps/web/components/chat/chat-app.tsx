"use client";

import * as React from "react";
import { useChat } from "@ai-sdk/react";
import { MotionConfig } from "motion/react";
import { ArrowDown, SquarePen } from "lucide-react";
import Link from "next/link";
import { cn } from "cn";

import { BrandMark } from "@/components/app-shell";
import { ChatRoom } from "@/components/chat/chat-room";
import { Composer } from "@/components/chat/composer";
import { relabel, type LabelNames } from "@/components/chat/labels";
import { MapView } from "@/components/chat/map-view";
import { MessageTurn } from "@/components/chat/message-turn";
import { NamePrompt } from "@/components/chat/name-prompt";
import { ShareButton } from "@/components/chat/share-button";
import { finishedResult, type ChatMessage, type SharedChat } from "@/components/chat/types";
import { Welcome } from "@/components/chat/welcome";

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

/** Close enough to the end that a new message should scroll into view. */
const NEAR_END = 120;

export function ChatApp({ initial }: { initial?: SharedChat }) {
  const [room] = React.useState(() => new ChatRoom(initial));
  const { id, me, info } = React.useSyncExternalStore(room.subscribe, room.getState, room.getInitialState);
  const { messages, sendMessage, regenerate, status, error, clearError } = useChat<ChatMessage>({ chat: room.chat });
  const [name, setName] = React.useState("");
  const [mapOpen, setMapOpen] = React.useState(false);
  /** Which search the map shows. Null follows the newest one. */
  const [pinnedSearch, setPinnedSearch] = React.useState<string | null>(null);
  const [selectedSpot, setSelectedSpot] = React.useState<string | null>(null);

  const busy = status === "submitted" || status === "streaming";
  React.useEffect(() => room.restore(), [room]);
  React.useEffect(() => (id && !busy ? room.watch() : undefined), [room, id, busy]);

  const isMine = (senderId: string | undefined) => !senderId || senderId === me?.participantId;
  const nameOf = (senderId: string | undefined): string => {
    const person = info?.participants.find((entry) => entry.id === (senderId ?? me?.participantId));
    if (isMine(senderId)) return person?.name ?? me?.name ?? "You";
    return person?.name ?? "Host";
  };
  const labelsFor = (senderId: string | undefined): LabelNames => ({
    you: isMine(senderId) ? "You" : nameOf(senderId),
    host: info ? nameOf(info.creatorId) : "Host",
  });

  const turns = toTurns(messages);
  const shared = info?.hasOtherParticipantMessage || me?.role === "member";
  const people = (info?.participants ?? []).map((person) => nameOf(person.id));
  const joiner = messages.find((message) => message.role === "user" && message.metadata?.senderId !== info?.creatorId);
  const creatorNeedsName =
    info?.hasOtherParticipantMessage &&
    me?.role === "creator" &&
    !me.name &&
    !info.participants.find((person) => person.id === me.participantId)?.name;

  const searches = turns.flatMap((turn) =>
    turn.flatMap((message) =>
      message.parts.flatMap((part) => {
        const result = part.type === "tool-findSpotsBetween" ? finishedResult(part) : undefined;
        return result && result.spots.length > 0 && part.type === "tool-findSpotsBetween"
          ? [{ id: part.toolCallId, result: relabel(result, labelsFor(turn[0].metadata?.senderId)) }]
          : [];
      }),
    ),
  );
  const shown = searches.find((search) => search.id === pinnedSearch) ?? searches.at(-1);

  const send = (text: string) => {
    clearError();
    room.bringName(id && (!me || creatorNeedsName) ? name.trim() : "");
    setPinnedSearch(null);
    setSelectedSpot(null);
    void sendMessage({ text });
  };

  const openMap = (searchId: string, spotId: string | null) => {
    setPinnedSearch(searchId);
    setSelectedSpot(spotId);
    setMapOpen(true);
  };

  const lastTurn = React.useRef<HTMLDivElement>(null);
  const newest = turns.at(-1)?.[0];
  const [seen, setSeen] = React.useState(newest?.id);
  const [nearEnd, setNearEnd] = React.useState(true);
  /** Someone else wrote while this reader was further up. */
  const [unseen, setUnseen] = React.useState(false);
  if (newest?.id !== seen) {
    setSeen(newest?.id);
    setUnseen(!nearEnd && !isMine(newest?.metadata?.senderId));
  }
  const showNewest = () => lastTurn.current?.scrollIntoView({ block: "start" });
  React.useEffect(() => {
    // Each question goes to the top, so its answer grows into view below it.
    if (seen && !unseen) showNewest();
  }, [seen, unseen]);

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
          <header className="flex min-h-16 shrink-0 flex-wrap items-center gap-2 px-5 py-3 sm:px-6">
            <Link href="/" aria-label="Restapronto home" className="mr-auto rounded-md py-2 focus-visible:outline-2">
              <BrandMark />
            </Link>
            {people.length > 1 && (
              <p
                aria-label={`In this chat: ${people.join(", ")}`}
                data-testid="people"
                className="order-last max-w-full truncate rounded-pill bg-tint px-3.5 py-1.5 text-sm font-semibold sm:order-none sm:max-w-60"
              >
                {people.join(" · ")}
              </p>
            )}
            {id && <ShareButton path={`/chat/${id}`} />}
            {!empty && (
              <button
                type="button"
                // A full load: the router still counts this page as /chat after the
                // address changed under it, so a push would keep the old chat.
                // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                onClick={() => window.location.assign("/chat")}
                aria-label="New search"
                className="flex h-10 items-center gap-2 rounded-pill border border-black/10 bg-white px-3 sm:px-4 text-sm font-semibold tracking-pill transition-colors hover:bg-secondary focus-visible:outline-2"
              >
                <SquarePen aria-hidden className="size-4" />
                <span className="hidden sm:inline">New search</span>
              </button>
            )}
          </header>

          {empty ? (
            <Welcome onPick={send} />
          ) : (
            <div
              onScroll={({ currentTarget: list }) => {
                const near = list.scrollHeight - list.scrollTop - list.clientHeight < NEAR_END;
                setNearEnd(near);
                if (near) setUnseen(false);
              }}
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain [container-type:size]"
            >
              <div className="mx-auto w-full max-w-3xl px-4 sm:px-6">
                {turns.map((turn, index) => {
                  const last = index === turns.length - 1;
                  const [question] = turn;
                  const senderId = question.metadata?.senderId;
                  const live =
                    (last && busy) || (info?.pending.some((entry) => entry.messageId === question.id) ?? false);
                  const failed = last && !live && (error ?? (turn.length === 1 && isMine(senderId) && me));
                  return (
                    <div
                      key={question.id}
                      ref={last ? lastTurn : undefined}
                      className={cn("flex flex-col gap-5 pt-2 pb-8", last && "min-h-[100cqh]")}
                    >
                      <MessageTurn
                        messages={turn}
                        live={live}
                        sender={shared ? nameOf(senderId) : undefined}
                        labels={labelsFor(senderId)}
                        selectedSpot={mapOpen ? selectedSpot : null}
                        onOpenMap={openMap}
                      />
                      {failed && (
                        <div
                          role="alert"
                          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-black/10 bg-white p-4 text-[15px]"
                        >
                          {error ? friendlyError(error) : "This one didn’t get an answer."}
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

          {unseen && (
            <button
              type="button"
              onClick={showNewest}
              className="mx-auto mt-2 flex h-10 max-w-[calc(100%-2rem)] shrink-0 items-center gap-2 rounded-pill bg-black px-4 text-sm font-semibold text-white focus-visible:outline-2"
            >
              <ArrowDown aria-hidden className="size-4 shrink-0" />
              <span className="truncate">New from {nameOf(newest?.metadata?.senderId)}</span>
            </button>
          )}
          {creatorNeedsName && (
            <NamePrompt
              joiner={nameOf(joiner?.metadata?.senderId)}
              value={name}
              onChange={setName}
              onSave={() => room.saveName(name.trim())}
            />
          )}
          <Composer
            busy={busy}
            followUp={!empty}
            name={id && me === null ? { value: name, onChange: setName } : undefined}
            onSend={send}
            onStop={() => void room.stop()}
          />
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
