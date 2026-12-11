import * as React from "react"

/**
 * Reveal
 *
 * Entrances that play once, the first time something scrolls into view.
 *
 * A group is any element with `data-revealed="false"` (`revealGroup()`).
 * `useReveals` watches the groups and flips the attribute when one arrives;
 * everything inside it marked with `data-reveal` (`reveal()`) then plays its
 * entrance, each at its own delay. The entrances themselves are CSS (see
 * `reveal-*` in global.css), so nothing runs per frame.
 *
 *   <li {...revealGroup(index * 120)}>
 *     <div {...reveal("pop")}>…</div>
 *     <p {...reveal("rise", 150)}>…</p>
 *   </li>
 *
 * Until the page's script has run nothing is hidden, and with reduced
 * motion things only fade in, together.
 */

type Kind =
  /** Rises into place out of a blur. For text. */
  | "rise"
  /** The same, from further away. For the biggest type. */
  | "loom"
  /** Rises a little as it grows to size. For drawings and tiles. */
  | "pop"
  /** Grows out of its bottom right corner, like a sent message. */
  | "send"
  /** Rolls up from behind a mask. Wrap it in an `overflow-hidden` box. */
  | "roll"

/** Marks an element to play `kind`, `at` ms after its group is revealed. */
export const reveal = (kind: Kind, at = 0) =>
  ({
    "data-reveal": kind,
    style: { "--reveal-at": `${at}ms` } as React.CSSProperties,
  }) as const

/** Marks a group. `base` delays everything in it, to stagger sibling groups. */
export const revealGroup = (base = 0) =>
  ({
    "data-revealed": "false",
    style: { "--reveal-base": `${base}ms` } as React.CSSProperties,
  }) as const

/**
 * Splits text into words that rise one after another. Anything that is not
 * a string (an accented phrase, say) rises as a single piece.
 */
export function Words({
  children,
  from = 0,
  step = 45,
}: {
  children: React.ReactNode
  /** When the first word starts, in ms. */
  from?: number
  /** The gap between one word and the next, in ms. */
  step?: number
}) {
  let index = 0
  const piece = (content: React.ReactNode) => {
    const at = from + index * step
    index += 1
    return (
      <span key={index} {...reveal("rise", at)} className="inline-block">
        {content}
      </span>
    )
  }

  return React.Children.toArray(children).flatMap((node) =>
    typeof node === "string"
      ? node
          .split(" ")
          .filter(Boolean)
          .flatMap((word) => [piece(word), " "])
      : [piece(node), " "],
  )
}

/** Plays every group's entrance the first time it scrolls into view. */
export function useReveals() {
  React.useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          ;(entry.target as HTMLElement).dataset.revealed = "true"
          observer.unobserve(entry.target)
        }
      },
      // A group has to be a little way into the viewport before it plays.
      { rootMargin: "0px 0px -12% 0px", threshold: 0.01 },
    )
    for (const group of document.querySelectorAll('[data-revealed="false"]')) {
      observer.observe(group)
    }
    return () => observer.disconnect()
  }, [])
}
