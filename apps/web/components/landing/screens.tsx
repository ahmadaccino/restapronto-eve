import * as React from "react"
import { cn } from "cn"
import {
  ArrowUpIcon,
  BatteryFullIcon,
  SignalIcon,
  WifiIcon,
} from "lucide-react"

import {
  chat,
  type ChatMessage,
  type Pick,
} from "@/config/site"
import { iLerp } from "@/lib/motion"
import { pageTop, useScrollModule, type Frame } from "@/lib/scroll-engine"

/**
 * Product screens.
 *
 * What the phone shows: the group chat. It is drawn inside a size container
 * (`PhoneScreen`), so every measure is in `cqw` and the whole screen scales
 * with the device.
 */

/** Every hour the status-bar clock passes on its way from before to after. */
const clockHours = Array.from(
  { length: Number(chat.clock.after) - Number(chat.clock.before) + 1 },
  (_, index) => Number(chat.clock.before) + index,
)

/**
 * `rolls` starts the clock at the earlier hour; it rolls forward once the
 * screen has `data-later="true"`.
 */
function StatusBar({ rolls, className }: { rolls?: boolean; className?: string }) {
  return (
    <div
      className={cn(
        "flex h-[15cqw] shrink-0 items-end justify-between px-[8cqw] pb-[1.5cqw] text-[4.6cqw] leading-none font-semibold",
        className,
      )}
    >
      <span className="flex tabular-nums">
        {rolls ? (
          <span className="h-[1em] overflow-hidden">
            <span
              style={
                {
                  "--roll": `${(-100 * (clockHours.length - 1)) / clockHours.length}%`,
                } as React.CSSProperties
              }
              className="flex flex-col transition-transform duration-700 ease-in-out-quart group-data-[later=true]/screen:translate-y-(--roll) motion-reduce:transition-none"
            >
              {clockHours.map((hour) => (
                <span key={hour} className="h-[1em]">
                  {hour}
                </span>
              ))}
            </span>
          </span>
        ) : (
          chat.clock.after
        )}
        :{chat.clock.minutes}
      </span>
      <span className="flex items-center gap-[1.4cqw] [&_svg]:size-[4.8cqw]">
        <SignalIcon strokeWidth={2.5} />
        <WifiIcon strokeWidth={2.5} />
        <BatteryFullIcon strokeWidth={2} />
      </span>
    </div>
  )
}

function Screen({
  rolls,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & { rolls?: boolean }) {
  return (
    <div
      className={cn(
        "group/screen absolute inset-0 flex flex-col overflow-hidden bg-white text-left font-medium tracking-[-0.02em] text-black",
        className,
      )}
      {...props}
    >
      <StatusBar rolls={rolls} />
      {children}
    </div>
  )
}

const tierTone: Record<Pick["tier"], string> = {
  S: "bg-black text-white",
  A: "bg-primary text-white",
  B: "bg-black/8 text-black",
}

function Tier({ tier, className }: { tier: Pick["tier"]; className?: string }) {
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full leading-none font-semibold",
        tierTone[tier],
        className,
      )}
    >
      {tier}
    </span>
  )
}

/* ------------------------------------------------------------------ */
/* Group chat                                                          */
/* ------------------------------------------------------------------ */

function Bubble({ message }: { message: ChatMessage }) {
  switch (message.kind) {
    case "them":
    case "me":
      return (
        <span
          className={cn(
            "max-w-[76%] rounded-[5.4cqw] px-[4.2cqw] py-[2.6cqw] text-[4.5cqw] leading-[1.25]",
            message.kind === "me"
              ? "self-end bg-primary text-white"
              : "self-start bg-[#efefef]",
          )}
        >
          {message.text}
        </span>
      )
    case "note":
      return (
        <span className="self-center px-[3cqw] py-[1.4cqw] text-center text-[3.9cqw] leading-[1.2] text-black/50">
          {message.text}
        </span>
      )
    case "link":
      return (
        <span className="max-w-[86%] self-start rounded-[5.4cqw] border border-black/10 bg-white px-[4.2cqw] py-[3cqw] text-[4.5cqw] leading-[1.25] shadow-[0_1.6cqw_4cqw_rgb(0_0_0/0.06)]">
          {message.text}
          <span className="mt-[1cqw] block text-[4cqw] text-primary underline underline-offset-[0.8cqw]">
            {message.link}
          </span>
        </span>
      )
    case "shortlist":
      return (
        <span className="w-[86%] self-start rounded-[5.4cqw] border border-black/10 bg-white px-[4.2cqw] py-[3cqw] text-[4.5cqw] leading-[1.25] shadow-[0_1.6cqw_4cqw_rgb(0_0_0/0.06)]">
          {message.text}
          <span className="mt-[2.4cqw] flex flex-col gap-[1.8cqw]">
            {message.picks.map((pick) => (
              <span key={pick.name} className="flex items-center gap-[2.4cqw]">
                <Tier tier={pick.tier} className="size-[6.4cqw] text-[3.4cqw]" />
                {pick.name}
              </span>
            ))}
          </span>
        </span>
      )
  }
}

function ChatFrame({
  children,
  ...props
}: React.ComponentProps<typeof Screen>) {
  return (
    <Screen {...props}>
      <div className="flex h-[12cqw] shrink-0 items-center justify-center border-b border-black/8 text-[4.2cqw] font-semibold">
        {chat.title}
      </div>
      {children}
      <div className="absolute inset-x-0 bottom-0 flex h-[21cqw] items-start gap-[2.4cqw] border-t border-black/6 bg-white px-[5cqw] pt-[3cqw]">
        <span className="flex h-[10.4cqw] flex-1 items-center rounded-full border border-black/12 px-[4cqw] text-[4cqw] text-black/35">
          iMessage
        </span>
        <span className="flex size-[10.4cqw] items-center justify-center rounded-full bg-primary text-white">
          <ArrowUpIcon strokeWidth={2.6} className="size-[5cqw]" />
        </span>
      </div>
    </Screen>
  )
}

/**
 * How a message waits off screen. Bubbles grow out of their tail corner;
 * notes only fade. Pair with classes that bring it to `scale-100` and
 * `opacity-100`.
 */
const arrives: Record<ChatMessage["kind"], string> = {
  them: "origin-bottom-left motion-safe:scale-60",
  link: "origin-bottom-left motion-safe:scale-60",
  shortlist: "origin-bottom-left motion-safe:scale-60",
  me: "origin-bottom-right motion-safe:scale-60",
  note: "",
}

const arrival =
  "flex shrink-0 flex-col opacity-0 transition-[opacity,scale] duration-300 ease-out-expo"

/** Somebody else is typing. Shown in a message's place just before it lands. */
function TypingDots() {
  return (
    <span className="absolute top-0 left-0 flex origin-bottom-left items-center gap-[1.2cqw] rounded-[5.4cqw] bg-[#efefef] px-[4.2cqw] py-[3.6cqw] opacity-0 motion-safe:group-data-[fresh=true]/msg:animate-[typing-bubble_900ms_ease-out_both]">
      {[0, 150, 300].map((delay) => (
        <span
          key={delay}
          style={{ animationDelay: `${delay}ms` }}
          className="size-[1.9cqw] rounded-full bg-black/45 motion-safe:group-data-[fresh=true]/msg:animate-[typing-dot_900ms_ease-in-out_infinite]"
        />
      ))}
    </span>
  )
}

/**
 * The whole conversation, played by the scrollbar. The first `start`
 * messages are there from the beginning; the rest arrive one at a time as
 * the surrounding card scrolls, and the thread slides up to make room.
 *
 * A message that arrives on its own is `fresh`: other people's show typing
 * dots first. When several land at once (a jump, a fast scroll) they just
 * appear.
 */
function ChatStory({
  thread,
  start,
}: {
  thread: readonly ChatMessage[]
  start: number
}) {
  const screenRef = React.useRef<HTMLDivElement>(null)
  const viewportRef = React.useRef<HTMLDivElement>(null)
  const listRef = React.useRef<HTMLDivElement>(null)
  const itemRefs = React.useRef<(HTMLSpanElement | null)[]>([])
  const later = thread.findIndex(
    (message) => message.kind === "note" && message.later,
  )

  useScrollModule(() => {
    let from = 0
    let to = 1
    let room = 0
    let bottoms: number[] = []
    let shown = -1

    return {
      resize(frame: Frame) {
        const viewport = viewportRef.current
        const card = viewport?.closest<HTMLElement>("[data-slot=band]")
        const sticky = viewport?.closest<HTMLElement>("[data-slot=phone-sticky]")
        const shim = sticky?.previousElementSibling as HTMLElement | null
        if (!viewport || !card || !shim) return

        // From the moment the phone pins until shortly before the card ends.
        const top = pageTop(card, frame)
        from = top + shim.offsetTop + shim.offsetHeight
        to = top + card.offsetHeight - 1.4 * frame.h

        room = viewport.clientHeight
        bottoms = itemRefs.current.map((el) =>
          el ? el.offsetTop + el.offsetHeight : 0,
        )
        shown = -1
      },
      render({ s }: Frame) {
        const extra = thread.length - start
        const count = Math.min(
          thread.length,
          start + Math.floor(iLerp(from, to, s) * (extra + 1)),
        )
        if (count === shown) return
        const fresh = shown !== -1 && count === shown + 1 ? count - 1 : -1
        shown = count

        itemRefs.current.forEach((el, index) => {
          if (!el) return
          el.dataset.shown = String(index < count)
          el.dataset.fresh = String(index === fresh)
        })
        if (screenRef.current) {
          screenRef.current.dataset.later = String(count > later)
        }
        const overflow = Math.max(0, (bottoms[count - 1] ?? 0) - room)
        if (listRef.current) {
          listRef.current.style.transform = `translate3d(0,${-overflow}px,0)`
        }
      },
    }
  })

  return (
    <ChatFrame ref={screenRef} rolls data-later={start > later}>
      <div ref={viewportRef} className="relative mb-[23cqw] flex-1 overflow-hidden">
        <div
          ref={listRef}
          className="flex flex-col gap-[2.4cqw] px-[5cqw] pt-[4cqw] transition-transform duration-500 ease-out-expo motion-reduce:transition-none"
        >
          {thread.map((message, index) => {
            const typed = message.kind !== "me" && message.kind !== "note"
            return (
              <span
                key={index}
                ref={(el) => {
                  itemRefs.current[index] = el
                }}
                data-shown={index < start}
                className="group/msg relative flex flex-col"
              >
                {typed && <TypingDots />}
                <span
                  className={cn(
                    arrival,
                    arrives[message.kind],
                    "group-data-[shown=true]/msg:scale-100 group-data-[shown=true]/msg:opacity-100",
                    typed &&
                      "motion-safe:group-data-[fresh=true]/msg:animate-[bubble-in_300ms_var(--ease-out-expo)_800ms_backwards]",
                  )}
                >
                  <Bubble message={message} />
                </span>
              </span>
            )
          })}
        </div>
      </div>
    </ChatFrame>
  )
}

export { ChatStory }
