import * as React from "react"
import { cn } from "cn"

import { faq } from "@/config/site"
import { Eyebrow, Title } from "@/components/ui/band"
import { reveal, revealGroup } from "@/components/ui/reveal"

/**
 * The FAQ, as a chat. Each question is a message you tap to send; the
 * answer comes back as a reply, after a moment of typing dots. Any number
 * can be open, and tapping a sent question takes its answer away again.
 *
 * It is all CSS off one `data-open` attribute: the row opens, the dots play
 * once, and the reply grows out of its tail corner behind them. With
 * reduced motion the reply just fades in.
 */

const bubble = "rounded-[1.3em] px-[1.1em] py-[0.7em] fs-24 leading-[135%] mobile:fs-17"

function Question({
  item,
  index,
  open,
  onToggle,
}: {
  item: (typeof faq.items)[number]
  index: number
  open: boolean
  onToggle: () => void
}) {
  const id = React.useId()

  return (
    <li data-open={open} {...reveal("send", index * 110)} className="group/q flex flex-col">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
        className={cn(
          bubble,
          "max-w-[85%] self-end border text-left transition-[background-color,border-color,color,scale] duration-150 ease-out active:scale-[0.97]",
          open
            ? "border-primary bg-primary text-white"
            : "border-black/15 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-black/5",
        )}
      >
        {item.question}
      </button>
      <div
        id={id}
        role="region"
        inert={!open}
        className="grid grid-rows-[0fr] transition-[grid-template-rows] duration-300 ease-out group-data-[open=true]/q:grid-rows-[1fr] motion-reduce:transition-none"
      >
        <div className="relative overflow-hidden">
          <span
            aria-hidden
            className="absolute top-[0.6em] left-0 flex origin-bottom-left items-center gap-[0.3em] rounded-[1.3em] bg-[#efefef] px-[1em] py-[0.85em] fs-24 opacity-0 motion-safe:group-data-[open=true]/q:animate-[typing-bubble_650ms_ease-out_both] mobile:fs-17"
          >
            {[0, 150, 300].map((delay) => (
              <span
                key={delay}
                style={{ animationDelay: `${delay}ms` }}
                className="size-[0.4em] rounded-full bg-black/45 motion-safe:group-data-[open=true]/q:animate-[typing-dot_900ms_ease-in-out_infinite]"
              />
            ))}
          </span>
          <p
            className={cn(
              bubble,
              "mt-[0.6em] w-fit max-w-[85%] origin-bottom-left bg-[#efefef] opacity-0 transition-[opacity,scale] duration-150 ease-out group-data-[open=true]/q:scale-100 group-data-[open=true]/q:opacity-100 group-data-[open=true]/q:duration-300 group-data-[open=true]/q:ease-out-expo motion-safe:scale-60 motion-safe:group-data-[open=true]/q:delay-500",
            )}
          >
            {item.answer}
          </p>
        </div>
      </div>
    </li>
  )
}

function Faq() {
  const [open, setOpen] = React.useState<ReadonlySet<number>>(() => new Set())

  const toggle = (index: number) =>
    setOpen((current) => {
      const next = new Set(current)
      if (!next.delete(index)) next.add(index)
      return next
    })

  return (
    <section id="faq" className="py-u-200 mobile:py-u-120">
      <div {...revealGroup()}>
        <Eyebrow>{faq.eyebrow}</Eyebrow>
        <Title enter="roll">{faq.title}</Title>
        <p
          {...reveal("rise", 300)}
          className="mt-u-32 text-center fs-26 leading-[130%] text-(color:--sk-muted) mobile:mt-u-16 mobile:fs-18"
        >
          {faq.hint}
        </p>
      </div>
      <ul
        {...revealGroup()}
        className="mx-auto mt-u-72 flex w-u-720 flex-col gap-[calc(var(--u)*16)] mobile:mt-u-40 mobile:w-u-342 mobile:gap-[calc(var(--u)*12)]">
        {faq.items.map((item, index) => (
          <Question
            key={item.question}
            item={item}
            index={index}
            open={open.has(index)}
            onToggle={() => toggle(index)}
          />
        ))}
      </ul>
    </section>
  )
}

export { Faq }
