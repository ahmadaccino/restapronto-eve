import { SearchProgress } from "@/components/chat/search-progress";
import { SpotResults } from "@/components/chat/spot-results";
import { finishedResult, type ChatMessage } from "@/components/chat/types";

export function MessageTurn({
  messages,
  live,
  selectedSpot,
  onOpenMap,
}: {
  messages: ChatMessage[];
  /** This turn is still being answered. */
  live: boolean;
  selectedSpot: string | null;
  onOpenMap: (searchId: string, spotId: string | null) => void;
}) {
  const answered = messages.some(
    (message) => message.role === "assistant" && message.parts.some((part) => part.type !== "step-start"),
  );

  return (
    <>
      {messages.map((message) =>
        message.parts.map((part, index) => {
          const key = `${message.id}-${index}`;
          if (part.type === "text") {
            if (!part.text) return null;
            return message.role === "user" ? (
              <p
                key={key}
                className="max-w-[85%] self-end rounded-[22px] rounded-br-md bg-brand-soft px-4 py-2.5 text-base leading-snug break-words whitespace-pre-wrap"
              >
                {part.text}
              </p>
            ) : (
              <p key={key} className="max-w-[62ch] text-base leading-relaxed break-words whitespace-pre-wrap">
                {part.text}
              </p>
            );
          }
          if (part.type !== "tool-findSpotsBetween") return null;
          if (part.state === "output-error") {
            return (
              <p key={key} className="rounded-2xl border border-black/10 bg-white p-4 text-[15px]">
                {part.errorText}
              </p>
            );
          }
          const result = finishedResult(part);
          return result ? (
            <SpotResults
              key={key}
              result={result}
              selectedSpot={selectedSpot}
              onOpenMap={(spotId) => onOpenMap(part.toolCallId, spotId)}
            />
          ) : (
            <SearchProgress key={key} part={part} live={live} />
          );
        }),
      )}
      {live && !answered && (
        <p className="flex h-6 items-center gap-1.5" aria-hidden>
          {[0, 1, 2].map((dot) => (
            <span
              key={dot}
              className="size-2 animate-[typing-dot_1.2s_infinite] rounded-full bg-black/40"
              style={{ animationDelay: `${dot * 150}ms` }}
            />
          ))}
        </p>
      )}
    </>
  );
}
