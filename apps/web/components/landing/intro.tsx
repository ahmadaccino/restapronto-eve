import * as React from "react"
import { cn } from "cn"
import { CheckIcon, CopyIcon } from "lucide-react"

import { chat, intro, site } from "@/config/site"
import { useCopyNumber } from "@/hooks/use-copy-number"
import {
  at,
  Avatar,
  DRAW,
  drawn,
  HIDE,
  Moving,
  POP,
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
 * How it works, in three steps: add the number, everyone taps the link, the
 * picks land in the chat. Each step is a flat drawing of the real thing.
 *
 * Side by side, the three drawings tell one story in a loop. Each step
 * plays for `STEP_SECONDS`, the finished picture is held
 * for a moment, then everything clears and it starts again. Stacked on a
 * small screen only one step is in view at a time, so each loops on its own.
 *
 * The drawings are built from `Sketch` parts (see ui/sketch.tsx). A loop only
 * runs while it is on screen, and with reduced motion the finished pictures
 * are simply shown.
 */

const STEP_SECONDS = 3
/** How long the finished picture is held before it clears. */
const HOLD_SECONDS = 1.2

const VIEW_BOX = "28 0 264 208"

const text = sketchText
const bubble = sketchBubble

/* The crew's avatars and what they are tinted. */
const crew = intro.crew.map((person, index) => ({
  ...person,
  tint: sketchTints[index % sketchTints.length],
}))

/** Step 1: the number is added to the group, next to everyone else. */
function AddDrawing({ cycle, timing }: SketchProps) {
  const xs = [69, 130, 191]
  const slot = 252

  return (
    <Sketch viewBox={VIEW_BOX}>
      {crew.map((person, index) => (
        <Avatar key={person.initial} x={xs[index]} y={122} r={24} tint={person.tint}>
          {person.initial}
        </Avatar>
      ))}
      <circle
        cx={slot}
        cy={122}
        r={23}
        className="fill-none stroke-(color:--sk-line) [stroke-dasharray:4_5] [stroke-width:1.5]"
      />
      <Moving cycle={cycle} timing={timing}>
        <g className={POP} style={at(timing, 0.2)}>
          <rect x={64} y={14} width={192} height={38} rx={19} className="fill-(--sk-ink)" />
          <text x={160} y={38} textAnchor="middle" className="fill-(--sk-bg) text-[14px] font-semibold">
            {site.number}
          </text>
        </g>
        <path
          d="M160 52 C160 86 252 60 252 96"
          {...drawn}
          className={cn(DRAW, "fill-none stroke-primary [stroke-linecap:round] [stroke-width:2]")}
          style={at(timing, 0.7)}
        />
        <g className={POP} style={at(timing, 1.15)}>
          <circle cx={slot} cy={122} r={24} className="fill-primary" />
          <text x={slot} y={127} textAnchor="middle" className="fill-white text-[15px] font-semibold">
            r.
          </text>
        </g>
        <text
          x={160}
          y={182}
          textAnchor="middle"
          className={cn(RISE, "fill-(--sk-muted) text-[13px]")}
          style={at(timing, 1.7)}
        >
          {intro.added}
        </text>
      </Moving>
    </Sketch>
  )
}

/** Step 2: each person taps the link and gives their answer. */
function TapDrawing({ cycle, timing }: SketchProps) {
  const xs = [70, 160, 250]

  return (
    <Sketch viewBox={VIEW_BOX}>
      <rect x={40} y={8} width={240} height={66} rx={20} className={bubble} />
      <text x={58} y={35} className={text}>
        {intro.link}
      </text>
      <text x={58} y={57} className="fill-primary text-[13px] underline">
        {site.formLink}
      </text>
      {crew.map((person, index) => (
        <Avatar key={person.initial} x={xs[index]} y={124} tint={person.tint}>
          {person.initial}
        </Avatar>
      ))}
      <Moving cycle={cycle} timing={timing}>
        {crew.map((person, index) => {
          const x = xs[index]
          const start = 0.25 + index * 0.8
          return (
            <React.Fragment key={person.initial}>
              <circle cx={146} cy={53} r={16} className={cn(RIPPLE, "fill-primary")} style={at(timing, start)} />
              <g className={POP} style={at(timing, start + 0.2)}>
                <rect
                  x={x - 40}
                  y={158}
                  width={80}
                  height={30}
                  rx={15}
                  className="fill-[#fff4ec] stroke-primary [stroke-width:1.5]"
                />
                <text x={x} y={177.5} textAnchor="middle" className="fill-(--sk-ink) text-[12px]">
                  {person.answer}
                </text>
              </g>
              <circle cx={x + 17} cy={108} r={9} className={cn(POP, "fill-(--sk-ink)")} style={at(timing, start + 0.35)} />
              <path
                d={`M${x + 13} ${108.5} l3 3 l5.5 -6`}
                {...drawn}
                className={cn(
                  DRAW,
                  "fill-none stroke-(color:--sk-bg) [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:1.8]",
                )}
                style={at(timing, start + 0.55)}
              />
            </React.Fragment>
          )
        })}
      </Moving>
    </Sketch>
  )
}

const tierFill = { S: "fill-(--sk-ink)", A: "fill-primary", B: "fill-(--sk-soft)" } as const
const tierText = { S: "fill-(--sk-bg)", A: "fill-white", B: "fill-(--sk-ink)" } as const

/** Step 3: the placeholders resolve into the ranked picks. */
function EatDrawing({ cycle, timing }: SketchProps) {
  const rows = chat.picks.map((pick, index) => ({ ...pick, y: 69 + index * 32 }))

  return (
    <Sketch viewBox={VIEW_BOX}>
      <rect x={40} y={8} width={240} height={152} rx={20} className={bubble} />
      <text x={58} y={35} className={text}>
        {intro.shortlist}
      </text>
      <Moving cycle={cycle} timing={timing}>
        {rows.map((row, index) => {
          const start = 0.2 + index * 0.25
          return (
            <React.Fragment key={row.name}>
              <g className={HIDE} style={at(timing, start)}>
                <circle cx={69} cy={row.y} r={11} className="fill-(--sk-soft)" />
                <rect x={90} y={row.y - 7} width={130 - index * 18} height={14} rx={7} className="fill-(--sk-soft)" />
              </g>
              <g className={POP} style={at(timing, start + 0.1)}>
                <circle cx={69} cy={row.y} r={11} className={tierFill[row.tier]} />
                <text
                  x={69}
                  y={row.y + 4}
                  textAnchor="middle"
                  className={cn(tierText[row.tier], "text-[11px] font-semibold")}
                >
                  {row.tier}
                </text>
              </g>
              <text x={90} y={row.y + 4.5} className={cn(RISE, text)} style={at(timing, start + 0.15)}>
                {row.name}
              </text>
            </React.Fragment>
          )
        })}
        <rect
          x={50}
          y={rows[0].y - 17}
          width={220}
          height={34}
          rx={17}
          {...drawn}
          className={cn(DRAW, "fill-none stroke-primary [stroke-width:2]")}
          style={{ ...at(timing, 1.3), animationDuration: "700ms" }}
        />
        <g className={POP} style={at(timing, 2)}>
          <rect x={190} y={170} width={90} height={32} rx={16} className="fill-primary" />
          <text x={235} y={190.5} textAnchor="middle" className="fill-white text-[13px]">
            {intro.reply}
          </text>
        </g>
      </Moving>
    </Sketch>
  )
}

const drawings = [AddDrawing, TapDrawing, EatDrawing] as const

function CopyNumber() {
  const { copied, label, copy } = useCopyNumber()
  const Icon = copied ? CheckIcon : CopyIcon

  return (
    <button
      type="button"
      onClick={copy}
      aria-live="polite"
      className="mt-u-24 inline-flex items-center gap-[0.5em] rounded-full border border-black/15 px-[1.1em] py-[0.6em] fs-18 leading-none transition-[background-color,scale] duration-150 ease-out active:scale-[0.97] mobile:mt-u-12 mobile:fs-14 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-black/5"
    >
      <Icon strokeWidth={2.2} className={cn("size-[1em]", copied && "text-primary")} />
      {label ?? intro.copyNumber}
    </button>
  )
}

const ALONE: Timing = { offset: 0, loop: STEP_SECONDS + HOLD_SECONDS }

function Step({
  index,
  stacked,
  shared,
}: {
  index: number
  stacked: boolean
  /** The loop all three steps share when they sit side by side. */
  shared: number
}) {
  const ref = React.useRef<HTMLLIElement>(null)
  const own = useLoop(ref, ALONE.loop, stacked)

  const step = intro.steps[index]
  const StepDrawing = drawings[index]
  const cycle = stacked ? own : shared
  const timing = stacked
    ? ALONE
    : {
        offset: index * STEP_SECONDS,
        loop: intro.steps.length * STEP_SECONDS + HOLD_SECONDS,
      }

  return (
    <li ref={ref} {...revealGroup(index * 110)}>
      <div {...reveal("pop")}>
        <StepDrawing cycle={cycle} timing={timing} />
      </div>
      {/* The word rolls up from behind its baseline. */}
      <p className="mt-u-32 -mb-[0.14em] overflow-hidden pb-[0.14em] fs-110 leading-none tracking-display mobile:mt-u-20 mobile:fs-64">
        <span {...reveal("roll", 120)} className="block">
          <span className="text-primary">{index + 1}</span> {step.word}
        </span>
      </p>
      <p
        {...reveal("rise", 260)}
        className="mt-u-16 fs-24 leading-[130%] text-(color:--sk-muted) mobile:mt-u-8 mobile:fs-18"
      >
        {step.line}
      </p>
      {index === 0 && (
        <div {...reveal("rise", 340)}>
          <CopyNumber />
        </div>
      )}
    </li>
  )
}

function Intro() {
  const ref = React.useRef<HTMLDivElement>(null)
  const stacked = useStacked()
  const shared = useLoop(
    ref,
    intro.steps.length * STEP_SECONDS + HOLD_SECONDS,
    !stacked,
  )

  return (
    <div ref={ref} id="intro" className="w-full py-u-200 mobile:py-u-120">
      <ol className="mx-auto grid w-u-1280 grid-cols-3 gap-x-[calc(var(--u)*64)] mobile:w-u-342 mobile:grid-cols-1 mobile:gap-y-[calc(var(--u)*72)]">
        {intro.steps.map((step, index) => (
          <Step key={step.word} index={index} stacked={stacked} shared={shared} />
        ))}
      </ol>
    </div>
  )
}

export { Intro }
