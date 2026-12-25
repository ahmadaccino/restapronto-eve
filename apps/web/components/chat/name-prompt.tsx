"use client";

import * as React from "react";
import * as motion from "motion/react-client";

/** Asks the person who started the chat for a name, once someone else is in it. */
export function NamePrompt({
  joiner,
  value,
  onChange,
  onSave,
}: {
  joiner: string;
  value: string;
  onChange: (name: string) => void;
  onSave: () => Promise<void>;
}) {
  const [status, setStatus] = React.useState<"idle" | "saving" | "failed">("idle");
  const id = React.useId();

  return (
    <motion.form
      data-testid="name-prompt"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      onSubmit={async (event) => {
        event.preventDefault();
        if (!value.trim() || status === "saving") return;
        setStatus("saving");
        await onSave().catch(() => setStatus("failed"));
      }}
      className="mx-auto w-full max-w-3xl shrink-0 px-4 pt-2 sm:px-6"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-3xl bg-brand-soft p-3 pl-4">
        <label htmlFor={id} className="min-w-0 flex-1 basis-60 text-[15px] leading-snug break-words">
          {joiner} joined — add your name so they know who’s chatting
        </label>
        <div className="flex flex-1 basis-60 gap-2">
          <input
            id={id}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            maxLength={30}
            autoComplete="given-name"
            placeholder="Your name"
            className="h-10 min-w-0 flex-1 rounded-pill border border-black/12 bg-white px-4 text-base outline-none placeholder:text-black/50 focus:border-primary"
          />
          <button
            type="submit"
            disabled={!value.trim() || status === "saving"}
            className="h-10 shrink-0 rounded-pill bg-black px-4 text-sm font-semibold text-white transition-colors focus-visible:outline-2 disabled:bg-black/10 disabled:text-black/50"
          >
            Save
          </button>
        </div>
        {status === "failed" && (
          <p role="alert" className="basis-full text-sm font-medium text-[#a63c06]">
            That didn’t save. Try again.
          </p>
        )}
      </div>
    </motion.form>
  );
}
