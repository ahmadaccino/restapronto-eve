import * as React from "react"
import { cn } from "cn"

import { reveal, Words } from "@/components/ui/reveal"

/**
 * Band
 *
 * A full-width stripe of the page. The surface runs to the edges of the
 * viewport; what is in it stays in the page column.
 *
 * `theme` paints the stripe and re-tints everything drawn on it: the themes
 * set the `--sk-*` colours that text, sketches and bars read (see
 * global.css). Dark and hot bands also tell the fixed nav to switch to its
 * light logo while it is over them.
 */

const themes = {
  dark: "theme-dark",
  warm: "theme-warm",
  hot: "theme-hot",
} as const

function Band({
  theme,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & { theme?: keyof typeof themes }) {
  return (
    <div
      data-slot="band"
      data-nav-tone={theme === "dark" || theme === "hot" ? "light" : undefined}
      className={cn(
        "relative ml-[calc(50%-50vw)] w-screen",
        theme && themes[theme],
        className,
      )}
      {...props}
    >
      <div className="relative mx-auto w-[100cqw]">{children}</div>
    </div>
  )
}

/**
 * The small label above a section's title. Inside a reveal group it rises
 * in first, and the title follows.
 */
function Eyebrow({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      {...reveal("rise")}
      className={cn(
        "text-center fs-22 leading-none text-(color:--sk-muted) mobile:fs-17",
        className,
      )}
      {...props}
    />
  )
}

/**
 * A section's title: big, tight and centred. `enter` is how it arrives
 * inside a reveal group, so sections do not all open the same way:
 *
 *   rise   the whole title settles in at once (the default)
 *   words  it comes into focus a word at a time
 *   roll   it rolls up from behind its own baseline
 */
function Title({
  className,
  enter = "rise",
  children,
  ...props
}: React.ComponentProps<"h2"> & { enter?: "rise" | "words" | "roll" }) {
  return (
    <h2
      className={cn(
        "mx-auto mt-u-32 w-u-1040 text-center fs-96 leading-[98%] tracking-display mobile:mt-u-20 mobile:w-u-342 mobile:fs-48",
        className,
      )}
      {...props}
    >
      {enter === "words" ? (
        <Words from={90}>{children}</Words>
      ) : enter === "roll" ? (
        /* The padding keeps descenders inside the mask. */
        <span className="-mb-[0.14em] block overflow-hidden pb-[0.14em]">
          <span {...reveal("roll", 90)} className="block">
            {children}
          </span>
        </span>
      ) : (
        <span {...reveal("rise", 90)} className="block">
          {children}
        </span>
      )}
    </h2>
  )
}

export { Band, Eyebrow, Title }
