import * as React from "react"
import { cn } from "cn"

/**
 * Phone
 *
 * A device that stays pinned to the middle of the viewport while the page
 * scrolls behind it.
 *
 *   <PhoneShim />                 lead-in space, so the phone starts in place
 *   <PhoneSticky>
 *     <PhoneStage>
 *       <PhoneBody />
 *       <PhoneScreen>…</PhoneScreen>
 *     </PhoneStage>
 *   </PhoneSticky>
 *   <PhoneShim />
 *
 * On wide viewports everything is sized from the width (`shim:`), on tall
 * ones from the height (`noshim:`), so the device always fits.
 */

/** Half a stage minus half a viewport. Collapses to 0 on tall viewports. */
function PhoneShim({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      aria-hidden
      data-slot="phone-shim"
      data-phone-shim=""
      className={cn("h-[calc(41.80556cqw-50vh)]", className)}
      {...props}
    />
  )
}

function PhoneSticky({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="phone-sticky"
      className={cn("sticky top-0 z-2 h-screen w-[100cqw]", className)}
      {...props}
    />
  )
}

function PhoneStage({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="phone-stage"
      className={cn(
        "relative top-1/2 w-[100cqw] -translate-y-1/2 overflow-x-hidden shim:h-[83.61111cqw] noshim:h-screen",
        className,
      )}
      {...props}
    />
  )
}

/** The device shell. 11 design px of bezel around the screen. */
function PhoneBody({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      aria-hidden
      data-slot="phone-body"
      className={cn(
        "absolute top-1/2 left-1/2 z-1 -translate-1/2 bg-[#0c0c0d]",
        "shadow-[inset_0_0_0_0.1vw_#2c2c30,0_2.2vw_4.4vw_-1.2vw_rgb(0_0_0/0.28)]",
        "shim:h-[41.41028cqw] shim:w-[20.32953cqw] shim:rounded-[2.84722cqw]",
        "noshim:h-[49.5274vh] noshim:w-[24.31454vh] noshim:rounded-[3.71vh]",
        className,
      )}
      {...props}
    />
  )
}

/** The display. A size container, so its content can be laid out in `cqw`. */
function PhoneScreen({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="phone-screen"
      className={cn(
        "absolute top-1/2 left-1/2 z-2 -translate-1/2 overflow-hidden bg-[#1c1c1c] [container-type:size]",
        "shim:h-[39.8825cqw] shim:w-[18.80175cqw] shim:rounded-[2.08333cqw]",
        "noshim:h-[47.7vh] noshim:w-[22.48714vh] noshim:rounded-[2.8vh]",
        className,
      )}
      {...props}
    />
  )
}

export { PhoneBody, PhoneScreen, PhoneShim, PhoneStage, PhoneSticky }
