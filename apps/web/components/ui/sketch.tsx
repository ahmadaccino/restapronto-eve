import * as React from "react"

/**
 * Sketch
 *
 * Flat SVG drawings that play a short story and loop. The parts are plain
 * one-shot CSS animations with a delay (see `sketch-*` in global.css): they
 * only touch transform, opacity and stroke offset, and nothing runs per
 * frame. The loop is a `key` that remounts the moving parts.
 *
 *   <Sketch viewBox="0 0 320 210">
 *     …what is always there…
 *     <Moving cycle={cycle} timing={timing}>
 *       <g className={POP} style={at(timing, 0.2)}>…</g>
 *     </Moving>
 *   </Sketch>
 *
 * `useLoop` gives the `cycle`: it only counts while the drawing is on
 * screen. With reduced motion nothing plays and the finished picture is
 * simply shown, so draw every part in its final state.
 */

/** Where a drawing sits in its loop: when it starts and how long the loop is. */
export type Timing = { offset: number; loop: number }
export type SketchProps = { cycle: number; timing: Timing }

/** The moving parts fade out over this long at the end of a loop. */
const CLEAR_SECONDS = 0.4

const box = "[transform-box:fill-box]"
const pop = "motion-safe:animate-[sketch-pop_500ms_var(--ease-out-expo)_both]"

/* How a part comes in. Each needs a delay from `at`. */
export const POP = `${box} [transform-origin:center] ${pop}`
/* Chat bubbles grow out of their tail corner. */
export const POP_LEFT = `${box} [transform-origin:bottom_left] ${pop}`
export const POP_RIGHT = `${box} [transform-origin:bottom_right] ${pop}`
export const RISE = "motion-safe:animate-[sketch-rise_500ms_var(--ease-out-expo)_both]"
/* For a stroke that also spreads `drawn`. */
export const DRAW = "motion-safe:animate-[sketch-draw_500ms_var(--ease-out-cubic)_both]"
/* A placeholder that makes way for the real thing. */
export const HIDE =
  "motion-safe:animate-[sketch-hide_300ms_ease-out_both] motion-reduce:opacity-0"
/* Something that fades in over what is already there, such as a veil. */
export const FADE = "motion-safe:animate-[sketch-fade_400ms_ease-out_both]"
/* A tap: it is only there while it spreads. */
export const RIPPLE = `${box} [transform-origin:center] opacity-0 motion-safe:animate-[sketch-ripple_600ms_ease-out]`

export const drawn = { pathLength: 1, strokeDasharray: 1 } as const

/** Start `seconds` into the drawing's part of the loop. */
export const at = (timing: Timing, seconds: number): React.CSSProperties => ({
  animationDelay: `${timing.offset + seconds}s`,
})

/*
 * Shared looks, so the drawings read as one family. Colours come from the
 * `--sk-*` variables, so a drawing follows the theme of the band it is on.
 */
export const sketchText = "fill-(--sk-ink) text-[13px]"
export const sketchBubble = "fill-(--sk-paper) stroke-(color:--sk-line) [stroke-width:1.5]"
export const sketchTints = ["fill-[#ffe1ca]", "fill-[#fdeaf4]", "fill-[#f0f0f0]"] as const

export function Sketch({
  viewBox,
  children,
}: {
  viewBox: string
  children: React.ReactNode
}) {
  return (
    <svg aria-hidden viewBox={viewBox} className="block w-full overflow-visible">
      {children}
    </svg>
  )
}

/** The moving parts of a drawing. They clear together at the end of a loop. */
export function Moving({
  cycle,
  timing,
  children,
}: SketchProps & { children: React.ReactNode }) {
  return (
    <g
      key={cycle}
      style={{ animationDelay: `${timing.loop - CLEAR_SECONDS}s` }}
      className="motion-safe:animate-[sketch-hide_400ms_ease-out_forwards]"
    >
      {children}
    </g>
  )
}

/** A person in the chat: a tinted circle with an initial. */
export function Avatar({
  x,
  y,
  r = 22,
  tint,
  children,
}: {
  x: number
  y: number
  r?: number
  tint: string
  children: React.ReactNode
}) {
  return (
    <>
      <circle cx={x} cy={y} r={r} className={tint} />
      <text
        x={x}
        y={y + r * 0.23}
        textAnchor="middle"
        style={{ fontSize: r * 0.62 }}
        className="fill-black font-semibold"
      >
        {children}
      </text>
    </>
  )
}

const STACKED_QUERY = "(max-width: 750px)"

/**
 * A counter that goes up each time the loop should start again: as soon as
 * the element comes on screen, then every `seconds` while it stays there.
 */
export function useLoop(
  ref: React.RefObject<HTMLElement | null>,
  seconds: number,
  enabled: boolean,
) {
  const [cycle, setCycle] = React.useState(0)

  React.useEffect(() => {
    const el = ref.current
    if (!el || !enabled) return
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return

    let timer = 0
    const observer = new IntersectionObserver(
      ([entry]) => {
        window.clearInterval(timer)
        if (!entry.isIntersecting) return
        const restart = () => setCycle((current) => current + 1)
        restart()
        timer = window.setInterval(restart, seconds * 1000)
      },
      { threshold: 0.4 },
    )
    observer.observe(el)
    return () => {
      observer.disconnect()
      window.clearInterval(timer)
    }
  }, [ref, seconds, enabled])

  return cycle
}

/** The layout has one breakpoint; below it, drawings stack. */
export function useStacked() {
  const [stacked, setStacked] = React.useState(false)

  React.useEffect(() => {
    const query = window.matchMedia(STACKED_QUERY)
    const update = () => setStacked(query.matches)
    update()
    query.addEventListener("change", update)
    return () => query.removeEventListener("change", update)
  }, [])

  return stacked
}
