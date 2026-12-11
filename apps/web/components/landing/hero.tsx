import * as React from "react"

import { hero } from "@/config/site"
import { remap, round } from "@/lib/motion"
import { useScrollModule, type Frame } from "@/lib/scroll-engine"
import { Band } from "@/components/ui/band"
import {
  PhoneBody,
  PhoneScreen,
  PhoneShim,
  PhoneStage,
  PhoneSticky,
} from "@/components/ui/phone"
import { ChatStory } from "@/components/landing/screens"

const words = [
  "bg-(image:--gradient-word-1) mobile:text-center",
  "bg-(image:--gradient-word-2) pt-[45vh] text-right mobile:text-center",
  "bg-(image:--gradient-word-3) pt-[45vh] text-center",
] as const

/**
 * The entrance, in ms from first paint. The title leads, a line at a time;
 * the glow opens up behind where the phone is about to be; the phone rises
 * into it. Three moves that overlap, done in about a second and a half. The
 * chat is already in the phone when it arrives.
 */
const ENTER = { title: 100, line: 90, aura: 250, phone: 350 } as const

/* The shell and the screen are two layers, so both get the same move. */
const phoneEnters = "animate-[hero-phone_1000ms_var(--ease-out-expo)_both]"
const phoneDelay = { animationDelay: `${ENTER.phone}ms` }

/**
 * The glow behind the phone. It rests at 75%, snaps to full as soon as the
 * page moves and then fades out over most of the first viewport.
 */
function HeroAura() {
  const ref = React.useRef<HTMLDivElement>(null)

  useScrollModule(() => {
    let start = 0
    let end = 0
    let hasMoved = false
    let written = -1

    const set = (opacity: number) => {
      const next = round(opacity, 6)
      if (next === written || !ref.current) return
      written = next
      ref.current.style.opacity = String(next)
    }

    return {
      resize({ h, isMobile }: Frame) {
        start = isMobile ? 50 : 100
        end = isMobile ? 0.6 * h : 0.85 * h
      },
      render({ s }: Frame) {
        if (s <= start) {
          // Leave the resting 75% alone until the page has moved once.
          if (hasMoved) set(1)
          return
        }
        hasMoved = true
        set(remap(start, end, 1, 0, s))
      },
    }
  })

  return (
    <div
      ref={ref}
      aria-hidden
      style={{ animationDelay: `${ENTER.aura}ms` }}
      className="absolute top-0 left-0 -z-1 size-full animate-[hero-aura_1400ms_var(--ease-out-expo)_backwards] overflow-hidden bg-white opacity-75 will-change-[opacity] after:absolute after:top-1/2 after:left-1/2 after:size-full after:-translate-1/2 after:bg-(image:--gradient-hero-aura) after:bg-size-[85%_85%] after:bg-center after:bg-no-repeat mobile:after:bg-size-[200%_100%]"
    />
  )
}

function Hero() {
  return (
    <header id="hero" className="relative pt-[100px] mobile:pt-[68px]">
      <Band className="bg-(image:--gradient-hero-mesh) bg-size-[100%_141.45833cqw] bg-bottom bg-no-repeat">
        {/*
         * The title and the phone are centred as a pair in the first
         * screen. On wide, short screens (`shim`) there is less height to
         * share, so the title sits higher and the phone closer to it; on
         * the shortest (`short`) the phone is drawn a little smaller too.
         */}
        <h1 className="relative z-4 text-center fs-81 leading-[104%] tracking-hero text-primary shim:-mb-[16cqw] shim:pt-u-16 short:shim:-mb-[19cqw] noshim:-mb-[10vh] noshim:pt-u-64 mobile:fs-48 mobile:noshim:pt-u-56">
          {hero.title.map((line, index) => (
            <span
              key={line}
              style={{ animationDelay: `${ENTER.title + index * ENTER.line}ms` }}
              className="block animate-[hero-rise_900ms_var(--ease-out-expo)_both]"
            >
              {line}
            </span>
          ))}
        </h1>
        <PhoneShim />
        <PhoneSticky>
          <PhoneStage className="short:shim:scale-[0.84]">
            <HeroAura />
            <PhoneBody className={phoneEnters} style={phoneDelay} />
            <PhoneScreen className={phoneEnters} style={phoneDelay}>
              <ChatStory thread={hero.thread} start={hero.threadStart} />
            </PhoneScreen>
          </PhoneStage>
        </PhoneSticky>
        <PhoneShim />
        <div
          aria-hidden
          className="relative z-1 w-full overflow-hidden px-u-64 pt-[15vh] pb-[80vh] fs-180 lh-180 tracking-display mobile:px-0 mobile:fs-120 mobile:lh-120"
        >
          {hero.words.map((word, index) => (
            /*
             * The gradient only paints inside the box, and the line box is
             * exactly one em tall, so descenders would be sliced off. The
             * tight tracking also pushes the last letter past the box's
             * right edge. The padding extends the paint area; the negative
             * margin gives the space back so nothing moves.
             */
            <div
              key={word}
              className={`-mx-[0.1em] -mb-[0.25em] px-[0.1em] pb-[0.25em] text-gradient ${words[index]}`}
            >
              {word}
            </div>
          ))}
        </div>
      </Band>
    </header>
  )
}

export { Hero }
