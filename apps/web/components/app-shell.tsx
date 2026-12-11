import * as React from "react";
import { cn } from "cn";

import { Wordmark } from "@/components/ui/wordmark";

/**
 * The app chrome that the taste form and the board share with the landing
 * page: a centred column that is a size container, so everything inside can
 * be measured in `cqw` (`--u` in globals.css) exactly like the marketing
 * page.
 */
function Page({ className, children, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="page"
      className={cn(
        "mx-auto w-full max-w-(--page-max) [container-type:inline-size]",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

/** The brand lockup at the size the app's headers use. */
function BrandMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "block h-[22px] w-[133px] mobile:h-[18px] mobile:w-[109px]",
        className,
      )}
    >
      <Wordmark className="fill-current" />
    </span>
  );
}

/**
 * A small pill of chrome, used for step counters and meta rows.
 */
function Chip({
  className,
  children,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-[6px] rounded-pill border border-black/10 bg-white px-[14px] py-[8px] fs-13 leading-none font-semibold tracking-pill text-black/60",
        className,
      )}
      {...props}
    >
      {children}
    </span>
  );
}

export { BrandMark, Chip, Page };
