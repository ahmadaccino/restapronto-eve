"use client";

import * as React from "react";
import { ArrowUp, Square } from "lucide-react";

export function Composer({
  busy,
  followUp,
  onSend,
  onStop,
}: {
  busy: boolean;
  followUp: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
}) {
  const [text, setText] = React.useState("");
  const ready = text.trim().length > 0 && !busy;

  const submit = () => {
    if (!ready) return;
    onSend(text.trim());
    setText("");
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      className="mx-auto w-full max-w-3xl shrink-0 px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6"
    >
      <div className="flex items-end gap-2 rounded-[26px] border border-black/12 bg-white p-2 shadow-pill transition-colors focus-within:border-primary/60">
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              submit();
            }
          }}
          rows={1}
          maxLength={1000}
          aria-label="Where is everyone, and what are you craving?"
          placeholder={followUp ? "Closer to someone? Open late?" : "Where is everyone, and what are you craving?"}
          className="field-sizing-content max-h-40 min-h-10 min-w-0 flex-1 resize-none bg-transparent px-3 py-2 text-base leading-6 outline-none placeholder:text-black/50"
        />
        {busy ? (
          <button
            type="button"
            onClick={onStop}
            aria-label="Stop"
            className="grid size-10 shrink-0 place-items-center rounded-full bg-black text-white focus-visible:outline-2"
          >
            <Square aria-hidden className="size-3.5 fill-current" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!ready}
            aria-label="Send"
            className="grid size-10 shrink-0 place-items-center rounded-full bg-primary text-white transition-colors focus-visible:outline-2 disabled:bg-black/10 disabled:text-black/40"
          >
            <ArrowUp aria-hidden className="size-5" />
          </button>
        )}
      </div>
    </form>
  );
}
