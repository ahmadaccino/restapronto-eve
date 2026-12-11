import * as React from "react"
import { cn } from "cn"

import { site } from "@/config/site"

/**
 * The brand lockup: the name, then a full stop in the accent colour.
 * Drawn on a 254×42 grid. Colour the name with a `fill-*` utility; the dot
 * keeps the accent on any background.
 */
function Wordmark({ className, ...props }: React.ComponentProps<"svg">) {
  return (
    <svg
      role="img"
      aria-label={site.name}
      viewBox="0 0 254 42"
      data-slot="wordmark"
      className={cn("block size-full overflow-visible", className)}
      {...props}
    >
      <text
        x="0"
        y="33"
        fontFamily="inherit"
        fontSize="41"
        fontWeight="700"
        letterSpacing="-2"
      >
        {site.wordmark}
        <tspan className="fill-accent">.</tspan>
      </text>
    </svg>
  )
}

export { Wordmark }
