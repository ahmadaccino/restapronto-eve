import * as React from "react"
import { cn } from "cn"

import { decides, intro } from "@/config/site"
import { Band, Eyebrow, Title } from "@/components/ui/band"
import {
  at,
  Avatar,
  DRAW,
  drawn,
  FADE,
  Moving,
  POP,
  RIPPLE,
  RISE,
  Sketch,
  sketchTints,
  useLoop,
  useStacked,
  type SketchProps,
  type Timing,
} from "@/components/ui/sketch"
import { reveal, revealGroup } from "@/components/ui/reveal"

/**
 * How it decides: the four rules behind a pick, each as a small drawing.
 *
 * In the grid the rules play one after another in a shared loop, so only
 * one thing moves at a time. Stacked on a small screen each loops on its
 * own when it comes into view.
 */

const RULE_SECONDS = 2.6
/** How long the finished pictures are held before they clear. */
const HOLD_SECONDS = 1.6

const VIEW_BOX = "0 0 320 190"

const slot = "fill-(--sk-soft)"
const label = "fill-(--sk-ink) text-[14px]"
const mark =
  "fill-none stroke-(color:--sk-bg) [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:1.6]"
/* Dims what a rule has ruled out. */
const veil = cn(FADE, "fill-(--sk-bg) opacity-[0.74]")
const strike = cn(DRAW, "fill-none stroke-ink [stroke-linecap:round] [stroke-width:1.5]")

const crew = intro.crew.map((person, index) => ({
  ...person,
  tint: sketchTints[index % sketchTints.length],
}))

/** A small verdict badge: a tick, or a cross in the accent colour. */
function Mark({
  x,
  y,
  ok,
  r = 7,
  style,
  drawStyle,
}: {
  x: number
  y: number
  ok: boolean
  r?: number
  style: React.CSSProperties
  drawStyle: React.CSSProperties
}) {
  const k = r / 7
  const d = ok
    ? `M${x - 3.2 * k} ${y + 0.2 * k} l${2.2 * k} ${2.2 * k} l${4.2 * k} ${-4.6 * k}`
    : `M${x - 2.6 * k} ${y - 2.6 * k} l${5.2 * k} ${5.2 * k} M${x + 2.6 * k} ${y - 2.6 * k} l${-5.2 * k} ${5.2 * k}`

  return (
    <>
      <circle cx={x} cy={y} r={r} className={cn(POP, ok ? "fill-(--sk-ink)" : "fill-accent")} style={style} />
      <path d={d} {...drawn} className={cn(DRAW, mark)} style={drawStyle} />
    </>
  )
}

const rowsY = [32, 95, 158]

/** Diets: every place is checked against every diet; one miss rules it out. */
function DietSketch({ cycle, timing }: SketchProps) {
  const xs = [218, 256, 294]

  return (
    <Sketch viewBox={VIEW_BOX}>
      {decides.places.map((place, row) => (
        <React.Fragment key={place.name}>
          <text x={0} y={rowsY[row] + 5} className={label}>
            {place.name}
          </text>
          {decides.diets.map((diet, index) => (
            <React.Fragment key={diet}>
              <circle cx={xs[index]} cy={rowsY[row]} r={15} className={slot} />
              <text x={xs[index]} y={rowsY[row] + 5} textAnchor="middle" className="text-[14px]">
                {diet}
              </text>
            </React.Fragment>
          ))}
        </React.Fragment>
      ))}
      <Moving cycle={cycle} timing={timing}>
        {decides.places.map((place, row) => {
          const y = rowsY[row]
          const start = 0.2 + row * 0.6
          return (
            <React.Fragment key={place.name}>
              {decides.diets.map((diet, index) => (
                <Mark
                  key={diet}
                  x={xs[index] + 11}
                  y={y - 11}
                  ok={index !== place.fails}
                  style={at(timing, start + index * 0.1)}
                  drawStyle={at(timing, start + index * 0.1 + 0.15)}
                />
              ))}
              {place.fails !== -1 && (
                <>
                  <path d={`M0 ${y} H196`} {...drawn} className={strike} style={at(timing, start + 0.5)} />
                  <rect x={-4} y={y - 24} width={328} height={44} className={veil} style={at(timing, start + 0.65)} />
                </>
              )}
            </React.Fragment>
          )
        })}
      </Moving>
    </Sketch>
  )
}

const HEART = "M0 6.5 C-9.5 -0.5 -6.5 -8 0 -3.4 C6.5 -8 9.5 -0.5 0 6.5 Z"

/** Cravings: loves add up, and a single nope takes a cuisine out. */
function CravingsSketch({ cycle, timing }: SketchProps) {
  const chip = { width: 118, height: 36 }
  const starts = [0.25, 0.95, 1.2]

  return (
    <Sketch viewBox={VIEW_BOX}>
      {decides.cuisines.map((cuisine, row) => (
        <React.Fragment key={cuisine.name}>
          <rect
            y={rowsY[row] - chip.height / 2}
            width={chip.width}
            height={chip.height}
            rx={chip.height / 2}
            className={slot}
          />
          <text x={16} y={rowsY[row] + 5} className={label}>
            {cuisine.name}
          </text>
        </React.Fragment>
      ))}
      <Moving cycle={cycle} timing={timing}>
        {decides.cuisines.map((cuisine, row) => {
          const y = rowsY[row]
          const start = starts[row]
          return (
            <React.Fragment key={cuisine.name}>
              {Array.from({ length: cuisine.loves }, (_, index) => (
                <g key={index} transform={`translate(${148 + index * 28} ${y})`}>
                  <path d={HEART} className={cn(POP, "fill-primary")} style={at(timing, start + index * 0.2)} />
                </g>
              ))}
              {cuisine.nope && (
                <>
                  <Mark
                    x={146}
                    y={y}
                    r={10}
                    ok={false}
                    style={at(timing, start)}
                    drawStyle={at(timing, start + 0.15)}
                  />
                  <path d={`M10 ${y} H${chip.width - 10}`} {...drawn} className={strike} style={at(timing, start + 0.3)} />
                  <rect x={-4} y={y - 24} width={328} height={48} className={veil} style={at(timing, start + 0.45)} />
                </>
              )}
            </React.Fragment>
          )
        })}
        <rect
          x={-4}
          y={rowsY[2] - chip.height / 2 - 4}
          width={chip.width + 8}
          height={chip.height + 8}
          rx={chip.height / 2 + 4}
          {...drawn}
          className={cn(DRAW, "fill-none stroke-primary [stroke-width:2]")}
          style={{ ...at(timing, 1.9), animationDuration: "600ms" }}
        />
      </Moving>
    </Sketch>
  )
}

/** Budgets: everyone marks their limit, and the lowest one is the cap. */
function BudgetSketch({ cycle, timing }: SketchProps) {
  const pill = { width: 68, height: 40, step: 84, y: 86 }
  const cap = Math.min(...decides.budgets)
  const centre = (index: number) => index * pill.step + pill.width / 2

  /* People who share a limit stand side by side over it. */
  const seats = decides.budgets.map((budget, person) => {
    const sharing = decides.budgets.filter((other) => other === budget).length
    const place = decides.budgets.slice(0, person).filter((other) => other === budget).length
    return centre(budget) + (place - (sharing - 1) / 2) * 32
  })

  return (
    <Sketch viewBox={VIEW_BOX}>
      {decides.prices.map((price, index) => (
        <React.Fragment key={price}>
          <rect
            x={index * pill.step}
            y={pill.y}
            width={pill.width}
            height={pill.height}
            rx={pill.height / 2}
            className={slot}
          />
          <text
            x={centre(index)}
            y={pill.y + 25}
            textAnchor="middle"
            className="fill-(--sk-ink) text-[14px] font-semibold"
          >
            {price}
          </text>
        </React.Fragment>
      ))}
      <Moving cycle={cycle} timing={timing}>
        {crew.map((person, index) => (
          <g key={person.initial} className={POP} style={at(timing, 0.3 + index * 0.3)}>
            <Avatar x={seats[index]} y={pill.y - 30} r={14} tint={person.tint}>
              {person.initial}
            </Avatar>
          </g>
        ))}
        <rect
          x={-5}
          y={pill.y - 5}
          width={cap * pill.step + pill.width + 10}
          height={pill.height + 10}
          rx={pill.height / 2 + 5}
          {...drawn}
          className={cn(DRAW, "fill-none stroke-primary [stroke-width:2]")}
          style={{ ...at(timing, 1.3), animationDuration: "700ms" }}
        />
        <rect
          x={(cap + 1) * pill.step - 6}
          y={pill.y - 2}
          width={(decides.prices.length - cap - 1) * pill.step + 6}
          height={pill.height + 4}
          className={veil}
          style={at(timing, 1.5)}
        />
        <text
          x={(cap * pill.step + pill.width) / 2}
          y={pill.y + pill.height + 32}
          textAnchor="middle"
          className={cn(RISE, "fill-primary text-[13px] font-semibold")}
          style={at(timing, 1.8)}
        >
          {decides.cap}
        </text>
      </Moving>
    </Sketch>
  )
}

/** Travel: everyone's trip to the midpoint takes about as long. */
function TravelSketch({ cycle, timing }: SketchProps) {
  const r = 15
  const homes = [
    { x: 40, y: 38 },
    { x: 286, y: 58 },
    { x: 92, y: 168 },
  ]
  const meet = { x: 166, y: 100 }

  /* Each route runs from the edge of an avatar to the middle. */
  const routes = homes.map((home) => {
    const dx = meet.x - home.x
    const dy = meet.y - home.y
    const length = Math.hypot(dx, dy)
    const from = { x: home.x + (dx / length) * (r + 4), y: home.y + (dy / length) * (r + 4) }
    return {
      d: `M${from.x.toFixed(1)} ${from.y.toFixed(1)} L${meet.x} ${meet.y}`,
      mid: { x: (from.x + meet.x) / 2, y: (from.y + meet.y) / 2 },
    }
  })

  return (
    <Sketch viewBox={VIEW_BOX}>
      {crew.map((person, index) => (
        <Avatar key={person.initial} x={homes[index].x} y={homes[index].y} r={r} tint={person.tint}>
          {person.initial}
        </Avatar>
      ))}
      <Moving cycle={cycle} timing={timing}>
        {routes.map((route, index) => (
          <path
            key={route.d}
            d={route.d}
            {...drawn}
            className={cn(DRAW, "fill-none stroke-(color:--sk-line) [stroke-linecap:round] [stroke-width:1.5]")}
            style={{ ...at(timing, 0.3 + index * 0.1), animationDuration: "700ms" }}
          />
        ))}
        <circle cx={meet.x} cy={meet.y} r={14} className={cn(RIPPLE, "fill-primary")} style={at(timing, 1.05)} />
        <g className={POP} style={at(timing, 1)}>
          <circle cx={meet.x} cy={meet.y} r={14} className="fill-primary" />
          <circle cx={meet.x} cy={meet.y} r={4.5} className="fill-white" />
        </g>
        {routes.map((route, index) => (
          <g key={route.d} className={RISE} style={at(timing, 1.35 + index * 0.1)}>
            <rect
              x={route.mid.x - 24}
              y={route.mid.y - 10}
              width={48}
              height={20}
              rx={10}
              className="fill-(--sk-paper) stroke-(color:--sk-line)"
            />
            <text
              x={route.mid.x}
              y={route.mid.y + 4}
              textAnchor="middle"
              className="fill-(--sk-muted) text-[11px]"
            >
              {decides.trip}
            </text>
          </g>
        ))}
      </Moving>
    </Sketch>
  )
}

const sketches = [DietSketch, CravingsSketch, BudgetSketch, TravelSketch] as const

const ALONE: Timing = { offset: 0, loop: RULE_SECONDS + HOLD_SECONDS }
const TOGETHER_SECONDS = decides.rules.length * RULE_SECONDS + HOLD_SECONDS

function Rule({
  index,
  stacked,
  shared,
}: {
  index: number
  stacked: boolean
  shared: number
}) {
  const ref = React.useRef<HTMLLIElement>(null)
  const own = useLoop(ref, ALONE.loop, stacked)

  const rule = decides.rules[index]
  const RuleSketch = sketches[index]
  const cycle = stacked ? own : shared
  const timing = stacked ? ALONE : { offset: index * RULE_SECONDS, loop: TOGETHER_SECONDS }

  return (
    <li
      ref={ref}
      {...revealGroup((index % 2) * 120)}
      data-reveal="pop"
      className="theme-light rounded-[40px] p-u-56 pt-u-64 mobile:rounded-[28px] mobile:p-u-24 mobile:pt-u-32"
    >
      <RuleSketch cycle={cycle} timing={timing} />
      <h3 className="mt-u-48 fs-44 leading-[105%] tracking-title mobile:mt-u-24 mobile:fs-28">
        {rule.title}
      </h3>
      <p className="mt-u-12 fs-22 leading-[135%] text-(color:--sk-muted) mobile:mt-u-8 mobile:fs-17">
        {rule.line}
      </p>
    </li>
  )
}

function Decides() {
  const ref = React.useRef<HTMLOListElement>(null)
  const stacked = useStacked()
  const shared = useLoop(ref, TOGETHER_SECONDS, !stacked)

  return (
    <section id="decides">
      <Band theme="warm" className="py-u-200 mobile:py-u-120">
        <div {...revealGroup()}>
          <Eyebrow>{decides.eyebrow}</Eyebrow>
          <Title>{decides.title}</Title>
          <p
            {...reveal("rise", 180)}
            className="mx-auto mt-u-32 w-u-700 text-center fs-26 leading-[130%] text-(color:--sk-muted) mobile:mt-u-16 mobile:w-u-342 mobile:fs-18"
          >
            {decides.lead}
          </p>
        </div>
        <ol
          ref={ref}
          className="mx-auto mt-u-110 grid w-u-1280 grid-cols-2 gap-[calc(var(--u)*24)] mobile:mt-u-56 mobile:w-u-358 mobile:grid-cols-1 mobile:gap-[calc(var(--u)*12)]"
        >
          {decides.rules.map((rule, index) => (
            <Rule key={rule.title} index={index} stacked={stacked} shared={shared} />
          ))}
        </ol>
      </Band>
    </section>
  )
}

export { Decides }
