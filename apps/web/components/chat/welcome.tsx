import { ArrowUpRight } from "lucide-react";

const PROMPTS = [
  "I'm in Frankfort IL, my buddy is in Elmhurst — find a Yemeni coffee spot between us",
  "Halal tacos between Bridgeview and Naperville, IL",
  "Late-night ramen near Logan Square, Chicago",
];

export function Welcome({ onPick }: { onPick: (prompt: string) => void }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="m-auto w-full max-w-2xl px-5 py-8 sm:px-6">
        <h1 className="text-[clamp(2.25rem,7vw,3.75rem)] leading-[1.02] font-semibold tracking-display text-balance">
          Meet in the middle.
        </h1>
        <p className="mt-4 max-w-[44ch] text-[17px] leading-relaxed text-pretty text-black/60">
          Say where everyone is and what you’re craving. You’ll get real places that are a fair drive for all of you.
        </p>
        <ul className="mt-8 flex flex-col gap-2.5">
          {PROMPTS.map((prompt) => (
            <li key={prompt}>
              <button
                type="button"
                onClick={() => onPick(prompt)}
                className="group flex w-full items-center justify-between gap-4 rounded-2xl border border-black/10 bg-white/85 px-4 py-3.5 text-left text-[15px] leading-snug transition-colors hover:border-primary/40 hover:bg-tint focus-visible:outline-2"
              >
                {prompt}
                <ArrowUpRight aria-hidden className="size-4 shrink-0 text-black/40 group-hover:text-primary" />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
