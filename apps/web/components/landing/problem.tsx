import * as React from "react"
import { cn } from "cn"

import { chat, intro, problem, site, type ChatMessage } from "@/config/site"
import { Band, Eyebrow, Title } from "@/components/ui/band"
import {
  at,
  Avatar,
  DRAW,
  drawn,
  Moving,
  POP,
  POP_LEFT,
  POP_RIGHT,
  RIPPLE,
  RISE,
  Sketch,
  sketchBubble,
  sketchText,
  sketchTints,
  useLoop,
  useStacked,
  type SketchProps,
  type Timing,
} from "@/components/ui/sketch"
import { reveal, revealGroup } from "@/components/ui/reveal"

/**
 * The problem, and the fix, as the same group chat played twice. Both start
 * from the same question. On the left the debate drags on for the whole
 * loop and ends in pizza; on the right the bot's link, a tap each and the
 * shortlist are done in a third of the time, and then it just waits.
 *
 * Side by side the two share one loop, so it reads as a race. Stacked on a
 * small screen each loops on its own.
 */

/** How long each chat takes to play out. */
const SLOW_SECONDS = 9
const FAST_SECONDS = 3.6
/** How long the finished picture is held before it clears. */
const HOLD_SECONDS = 1.6

const WIDTH = 320
const VIEW_BOX = `0 0 ${WIDTH} 300`

const BUBBLE = 30
const GAP = 8

/* SVG text cannot size its own bubble, so widths come from the text length. */
const widthOf = (text: string) => Math.round(text.length * 6.6 + 28)

function Message({
  side,
  y,
  children,
  className,
  style,
}: {
  side: "them" | "me"
  y: number
  children: string
  className?: string
  style?: React.CSSProperties
}) {
  const width = widthOf(children)
  const x = side === "me" ? WIDTH - width : 0

  return (
    <g className={className} style={style}>
      <rect
        x={x}
        y={y}
        width={width}
        height={BUBBLE}
        rx={BUBBLE / 2}
        className={side === "me" ? "fill-primary" : "fill-(--sk-soft)"}
      />
      <text
        x={x + 14}
        y={y + 19.5}
        className={cn("text-[13px]", side === "me" ? "fill-white" : "fill-(--sk-ink)")}
      >
        {children}
      </text>
    </g>
  )
}

/** The question both chats start from. It is always there. */
const [question, ...debate] = problem.without.thread

const sideOf = (message: ChatMessage) => (message.kind === "me" ? "me" : "them")

/** Without: the debate, one message at a time, for the whole loop. */
function WithoutSketch({ cycle, timing }: SketchProps) {
  const pace = (SLOW_SECONDS - 1.2) / debate.length
  /* Each message starts where the one before it ended. */
  const rows = debate
    .reduce<{ rows: { message: ChatMessage; top: number; delay: number }[]; y: number }>(
      (acc, message, index) => ({
        rows: [
          ...acc.rows,
          { message, top: acc.y, delay: 0.6 + index * pace },
        ],
        y: acc.y + (message.kind === "note" ? BUBBLE : BUBBLE + GAP),
      }),
      { rows: [], y: BUBBLE + GAP },
    )
    .rows

  return (
    <Sketch viewBox={VIEW_BOX}>
      <Message side={sideOf(question)} y={0}>
        {question.text}
      </Message>
      <Moving cycle={cycle} timing={timing}>
        {rows.map(({ message, top, delay }) =>
          message.kind === "note" ? (
            <text
              key={top}
              x={WIDTH / 2}
              y={top + 15}
              textAnchor="middle"
              className={cn(RISE, "fill-(--sk-muted) text-[12px]")}
              style={at(timing, delay)}
            >
              {message.text}
            </text>
          ) : (
            <Message
              key={top}
              side={sideOf(message)}
              y={top}
              className={sideOf(message) === "me" ? POP_RIGHT : POP_LEFT}
              style={at(timing, delay)}
            >
              {message.text}
            </Message>
          ),
        )}
      </Moving>
    </Sketch>
  )
}

const tierFill = { S: "fill-(--sk-ink)", A: "fill-primary", B: "fill-(--sk-soft)" } as const
const tierText = { S: "fill-(--sk-bg)", A: "fill-white", B: "fill-(--sk-ink)" } as const

/** With: the link, a tap from each person, and the shortlist. */
function WithSketch({ cycle, timing }: SketchProps) {
  const link = { y: 38, width: 236, height: 54 }
  const crewY = 114
  const list = { y: 136, width: 236, height: 112 }
  const rows = chat.picks.map((pick, index) => ({ ...pick, y: list.y + 46 + index * 24 }))

  return (
    <Sketch viewBox={VIEW_BOX}>
      <Message side={sideOf(question)} y={0}>
        {question.text}
      </Message>
      <Moving cycle={cycle} timing={timing}>
        <g className={POP_LEFT} style={at(timing, 0.5)}>
          <rect y={link.y} width={link.width} height={link.height} rx={18} className={sketchBubble} />
          <text x={16} y={link.y + 22} className={sketchText}>
            {intro.link}
          </text>
          <text x={16} y={link.y + 41} className="fill-primary text-[13px] underline">
            {site.formLink}
          </text>
        </g>
        {intro.crew.map((person, index) => {
          const x = 14 + index * 34
          const start = 1 + index * 0.3
          return (
            <React.Fragment key={person.initial}>
              <circle
                cx={104}
                cy={link.y + 37}
                r={16}
                className={cn(RIPPLE, "fill-primary")}
                style={at(timing, start)}
              />
              <g className={POP} style={at(timing, start + 0.15)}>
                <Avatar x={x} y={crewY} r={13} tint={sketchTints[index % sketchTints.length]}>
                  {person.initial}
                </Avatar>
                <circle cx={x + 10} cy={crewY - 9} r={6.5} className="fill-(--sk-ink)" />
              </g>
              <path
                d={`M${x + 7.2} ${crewY - 8.8} l2 2 l3.8 -4.2`}
                {...drawn}
                className={cn(
                  DRAW,
                  "fill-none stroke-(color:--sk-bg) [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:1.4]",
                )}
                style={at(timing, start + 0.4)}
              />
            </React.Fragment>
          )
        })}
        <g className={POP_LEFT} style={at(timing, 2.1)}>
          <rect y={list.y} width={list.width} height={list.height} rx={18} className={sketchBubble} />
          <text x={16} y={list.y + 24} className={sketchText}>
            {intro.shortlist}
          </text>
        </g>
        {rows.map((row, index) => (
          <g key={row.name} className={RISE} style={at(timing, 2.35 + index * 0.18)}>
            <circle cx={26} cy={row.y} r={9.5} className={tierFill[row.tier]} />
            <text
              x={26}
              y={row.y + 3.8}
              textAnchor="middle"
              className={cn(tierText[row.tier], "text-[10px] font-semibold")}
            >
              {row.tier}
            </text>
            <text x={44} y={row.y + 4.5} className={sketchText}>
              {row.name}
            </text>
          </g>
        ))}
        <rect
          x={9}
          y={rows[0].y - 14}
          width={list.width - 18}
          height={28}
          rx={14}
          {...drawn}
          className={cn(DRAW, "fill-none stroke-primary [stroke-width:2]")}
          style={{ ...at(timing, 2.9), animationDuration: "600ms" }}
        />
        <Message side="me" y={258} className={POP_RIGHT} style={at(timing, 3.25)}>
          {intro.reply}
        </Message>
      </Moving>
    </Sketch>
  )
}

const sides = [
  {
    ...problem.without,
    seconds: SLOW_SECONDS,
    Chat: WithoutSketch,
    statTone: "opacity-30",
  },
  {
    ...problem.with,
    seconds: FAST_SECONDS,
    Chat: WithSketch,
    statTone: "text-primary",
  },
] as const

/** The loop both chats share when they sit side by side. */
const TOGETHER: Timing = { offset: 0, loop: SLOW_SECONDS + HOLD_SECONDS }

function Side({
  side,
  index,
  stacked,
  shared,
}: {
  side: (typeof sides)[number]
  index: number
  stacked: boolean
  shared: number
}) {
  const ref = React.useRef<HTMLDivElement>(null)
  const alone: Timing = { offset: 0, loop: side.seconds + HOLD_SECONDS }
  const own = useLoop(ref, alone.loop, stacked)

  const cycle = stacked ? own : shared
  const timing = stacked ? alone : TOGETHER

  return (
    <div ref={ref} {...revealGroup(index * 160)}>
      <p {...reveal("rise")} className="fs-22 leading-none text-(color:--sk-muted) mobile:fs-17">
        {side.label}
      </p>
      <p
        {...reveal("loom", 80)}
        className={cn(
          "mt-u-16 fs-170 leading-[90%] tracking-display mobile:mt-u-8 mobile:fs-96",
          side.statTone,
        )}
      >
        {side.stat}
      </p>
      <div {...reveal("rise", 300)} className="mt-u-56 mobile:mt-u-32">
        <side.Chat cycle={cycle} timing={timing} />
      </div>
      <p
        {...reveal("rise", 420)}
        className="mt-u-48 fs-36 leading-[110%] tracking-title mobile:mt-u-24 mobile:fs-24"
      >
        {side.result}
      </p>
    </div>
  )
}

function Problem() {
  const ref = React.useRef<HTMLDivElement>(null)
  const stacked = useStacked()
  const shared = useLoop(ref, TOGETHER.loop, !stacked)

  return (
    <section id="problem">
      <Band theme="dark" className="py-u-200 mobile:py-u-120">
        <div {...revealGroup()}>
          <Eyebrow>{problem.eyebrow}</Eyebrow>
          <Title enter="words">
            {problem.title}
            <span className="text-gradient bg-(image:--gradient-accent)">
              {problem.titleAccent}
            </span>
          </Title>
        </div>
        <div
          ref={ref}
          className="mx-auto mt-u-140 grid w-u-1120 grid-cols-2 gap-x-[calc(var(--u)*160)] mobile:mt-u-72 mobile:w-u-342 mobile:grid-cols-1 mobile:gap-y-[calc(var(--u)*96)]"
        >
          {sides.map((side, index) => (
            <Side
              key={side.label}
              side={side}
              index={index}
              stacked={stacked}
              shared={shared}
            />
          ))}
        </div>
      </Band>
    </section>
  )
}

export { Problem }
