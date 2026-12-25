"use client";

import * as React from "react";
import { ArrowUp, Square } from "lucide-react";

export function Composer({
  busy,
  followUp,
  name,
  onSend,
  onStop,
}: {
  busy: boolean;
  followUp: boolean;
  /** Present for someone who has yet to join: a message then needs a name too. */
  name?: { value: string; onChange: (name: string) => void };
  onSend: (text: string) => void;
  onStop: () => void;
}) {
  const [text, setText] = React.useState("");
  const [nameMissing, setNameMissing] = React.useState(false);
  const nameField = React.useRef<HTMLInputElement>(null);
  const messageField = React.useRef<HTMLTextAreaElement>(null);
  const nameId = React.useId();
  const ready = text.trim().length > 0 && !busy;

  const submit = () => {
    if (!ready) return;
    if (name && !name.value.trim()) {
      setNameMissing(true);
      nameField.current?.focus();
      return;
    }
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
      {name && (
        <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 px-1">
          <label htmlFor={nameId} className="text-[15px] font-medium">
            Your name to join the chat
          </label>
          <input
            ref={nameField}
            id={nameId}
            value={name.value}
            onChange={(event) => {
              name.onChange(event.target.value);
              setNameMissing(false);
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing || ready) return;
              event.preventDefault();
              messageField.current?.focus();
            }}
            maxLength={30}
            autoComplete="given-name"
            placeholder="Your name"
            aria-invalid={nameMissing}
            aria-describedby={nameMissing ? `${nameId}-error` : undefined}
            className="h-10 min-w-0 flex-1 basis-40 rounded-pill border border-black/12 bg-white px-4 text-base outline-none placeholder:text-black/50 focus:border-primary aria-invalid:border-[#a63c06]"
          />
          {nameMissing && (
            <p id={`${nameId}-error`} role="alert" className="basis-full text-sm font-medium text-[#a63c06]">
              Add your name to send this.
            </p>
          )}
        </div>
      )}
      <div className="flex items-end gap-2 rounded-[26px] border border-black/12 bg-white p-2 shadow-pill transition-colors focus-within:border-primary/60">
        <textarea
          ref={messageField}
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
