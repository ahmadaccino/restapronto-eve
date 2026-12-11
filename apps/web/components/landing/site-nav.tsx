import * as React from "react"
import Link from "next/link"
import { CheckIcon, UserRoundPlusIcon } from "lucide-react"

import { site } from "@/config/site"
import { useCopyNumber } from "@/hooks/use-copy-number"
import { pageTop, useScrollModule, type Frame } from "@/lib/scroll-engine"
import { Button } from "@/components/ui/button"
import { Wordmark } from "@/components/ui/wordmark"

/**
 * The fixed header. The logo and the button sit a gutter in from each side
 * and the button the same distance from the top.
 *
 * The wordmark turns white while it is over a band that asks for it
 * (`data-nav-tone="light"`: the dark and the brand-coloured ones).
 *
 * The button copies the number to add and shows it for a moment.
 */
function SiteNav() {
  const logoRef = React.useRef<HTMLAnchorElement>(null)
  const { copied, label, copy } = useCopyNumber()

  useScrollModule(() => {
    /** Scroll ranges during which the logo's middle is over a light-tone band. */
    let ranges: [from: number, to: number][] = []
    let light = false

    return {
      resize(frame: Frame) {
        const logo = logoRef.current
        if (!logo) return
        // The logo is fixed, so its middle is a constant viewport offset.
        const middle = 0.5 * logo.offsetHeight + logo.getBoundingClientRect().top
        ranges = Array.from(
          document.querySelectorAll<HTMLElement>('[data-nav-tone="light"]'),
          (band) => {
            const top = pageTop(band, frame) - middle
            return [top, top + band.offsetHeight]
          },
        )
        light = false
        logo.dataset.tone = "dark"
      },
      render({ s }: Frame) {
        const next = ranges.some(([from, to]) => s > from && s < to)
        if (next === light || !logoRef.current) return
        light = next
        logoRef.current.dataset.tone = light ? "light" : "dark"
      },
    }
  })

  const layer =
    "absolute top-0 left-0 size-full transition-opacity duration-200 ease-out-cubic"

  return (
    <nav className="fixed top-0 left-0 z-4 w-full">
      <Link
        ref={logoRef}
        href="/"
        data-tone="dark"
        className="group/logo absolute top-[38px] left-(--gutter) block h-[24px] w-[145.14286px] mobile:top-[26px] mobile:h-[18px] mobile:w-[108.85714px]"
      >
        <div className={`${layer} group-data-[tone=light]/logo:opacity-0`}>
          <Wordmark className="fill-black" />
        </div>
        <div
          aria-hidden
          className={`${layer} opacity-0 group-data-[tone=light]/logo:opacity-100`}
        >
          <Wordmark className="fill-white" />
        </div>
      </Link>
      <Button
        variant="pill"
        onClick={copy}
        aria-live="polite"
        className="absolute top-(--gutter) right-(--gutter)"
      >
        {copied ? (
          <CheckIcon strokeWidth={2.6} className="text-primary" />
        ) : (
          <UserRoundPlusIcon strokeWidth={2.2} />
        )}
        <span data-slot="button-label">{label ?? site.cta}</span>
      </Button>
    </nav>
  )
}

export { SiteNav }
