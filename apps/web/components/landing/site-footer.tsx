import { ArrowUpRightIcon, DownloadIcon } from "lucide-react"

import { footer, site } from "@/config/site"
import { useCopyNumber } from "@/hooks/use-copy-number"
import { Band, Eyebrow } from "@/components/ui/band"
import { reveal, revealGroup } from "@/components/ui/reveal"
import { Wordmark } from "@/components/ui/wordmark"

/**
 * The end of the page is its call to action: a band in the brand colour
 * with the number set as large as it will go, which copies itself when
 * tapped. Under it, the closing line and a quiet row with the wordmark, the
 * one link and the copyright.
 *
 * The number arrives a character at a time, each rolling up from behind
 * the baseline, like a counter settling.
 */
function SiteFooter() {
  const { copied, label, copy } = useCopyNumber()
  const [line, accent] = footer.line

  return (
    <footer>
      <Band theme="hot" className="pt-u-200 pb-[32px] mobile:pt-u-120">
        <div {...revealGroup()} className="px-(--gutter) text-center">
          <Eyebrow>{footer.eyebrow}</Eyebrow>
          <button
            type="button"
            onClick={copy}
            aria-label={site.number}
            className="mt-u-32 fs-150 leading-none tracking-display tabular-nums transition-[color,scale] duration-150 ease-out active:scale-[0.97] mobile:mt-u-20 mobile:fs-36 [@media(hover:hover)_and_(pointer:fine)]:hover:text-black"
          >
            {/* The padding keeps the brackets inside each character's mask. */}
            <span
              aria-hidden
              className="-my-[0.2em] flex overflow-hidden py-[0.2em] whitespace-pre underline decoration-[0.045em] underline-offset-[0.1em]"
            >
              {Array.from(site.number, (character, index) => (
                <span key={index} {...reveal("roll", 120 + index * 28)}>
                  {character}
                </span>
              ))}
            </span>
          </button>
          <p
            aria-live="polite"
            {...reveal("rise", 700)}
            className="mt-u-32 fs-22 leading-[135%] text-(color:--sk-muted) mobile:mt-u-16 mobile:fs-16"
          >
            {label ? (copied ? footer.copied : footer.byHand) : footer.hint}
          </p>
          <p
            {...reveal("rise", 850)}
            className="mt-u-140 fs-64 leading-[105%] tracking-title mobile:mt-u-72 mobile:fs-32"
          >
            {line} <span className="text-black">{accent}</span>
          </p>
        </div>
        <div className="mx-(--gutter) mt-u-200 flex items-center justify-between gap-[24px] text-[14px] leading-none text-(color:--sk-muted) mobile:mt-u-100 mobile:flex-col mobile:gap-[20px]">
          <div className="h-[18px] w-[109px]">
            <Wordmark className="fill-white" />
          </div>
          {/*
            The quiet way to save the card. It downloads a vCard, so iOS offers
            "Save contact" and the thread shows Pronto instead of a number.
            Deliberately a text link in the footer row: the number above stays
            the one call to action.
          */}
          <a
            href={site.contactCard}
            download="pronto.vcf"
            className="inline-flex items-center gap-[4px] text-white underline-offset-4 [@media(hover:hover)_and_(pointer:fine)]:hover:underline"
          >
            {footer.contactLabel}
            <DownloadIcon strokeWidth={2.2} className="size-[15px]" />
          </a>
          <a
            href={site.boardUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-[4px] text-white underline-offset-4 [@media(hover:hover)_and_(pointer:fine)]:hover:underline"
          >
            {footer.boardLabel}
            <ArrowUpRightIcon strokeWidth={2.2} className="size-[15px]" />
          </a>
          <p>{footer.note}</p>
        </div>
      </Band>
    </footer>
  )
}

export { SiteFooter }
