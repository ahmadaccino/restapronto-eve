"use client";

import * as React from "react";
import { Check, Link2 } from "lucide-react";

const SHOWN_FOR = 2_000;

export function ShareButton({ path }: { path: string }) {
  const [copied, setCopied] = React.useState(false);
  const timer = React.useRef(0);
  React.useEffect(() => () => window.clearTimeout(timer.current), []);

  const share = async () => {
    const url = window.location.origin + path;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // No clipboard access: the share sheet, or a prompt to copy from by hand.
      if (navigator.share) await navigator.share({ url }).catch(() => {});
      else window.prompt("Copy this link", url);
      return;
    }
    setCopied(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), SHOWN_FOR);
  };

  return (
    <button
      type="button"
      onClick={() => void share()}
      className="flex h-10 items-center gap-2 rounded-pill bg-black px-4 text-sm font-semibold tracking-pill whitespace-nowrap text-white transition-colors hover:bg-black/80 focus-visible:outline-2"
    >
      {copied ? <Check aria-hidden className="size-4" /> : <Link2 aria-hidden className="size-4" />}
      <span aria-live="polite">{copied ? "Link copied" : "Share"}</span>
    </button>
  );
}
