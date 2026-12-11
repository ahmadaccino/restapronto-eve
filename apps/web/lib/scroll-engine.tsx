import * as React from "react"

/**
 * One scroll listener, one rAF, one debounced resize for the whole page.
 *
 * Components register a module with `useScrollModule`. A module measures
 * the layout in `resize` and writes styles in `render`. Reads and writes are
 * kept in separate passes so scrolling never forces layout.
 */

export type Frame = {
  /** Scroll position in px. */
  s: number
  w: number
  h: number
  isMobile: boolean
  /** The visitor asked for less motion: keep fades, drop movement. */
  reduced: boolean
}

export type ScrollModule = {
  resize?(frame: Frame): void
  render(frame: Frame): void
}

const MOBILE_QUERY = "(max-width: 750px)"
const REDUCED_QUERY = "(prefers-reduced-motion: reduce)"
const RESIZE_DELAY = 100

class ScrollEngine {
  private modules: ScrollModule[] = []
  private frame: Frame = {
    s: 0,
    w: 0,
    h: 0,
    isMobile: false,
    reduced: false,
  }
  private reducedQuery: MediaQueryList | null = null
  private ticking = false
  private running = false
  private resizeTimer = 0
  private observer: ResizeObserver | null = null
  private lastBodyHeight = 0

  add(mod: ScrollModule) {
    this.modules.push(mod)
    if (this.running) {
      mod.resize?.(this.frame)
      mod.render(this.frame)
    }
  }

  remove(mod: ScrollModule) {
    const index = this.modules.indexOf(mod)
    if (index !== -1) this.modules.splice(index, 1)
  }

  start() {
    if (this.running) return
    this.running = true

    if ("scrollRestoration" in history) history.scrollRestoration = "manual"

    this.resize()

    window.addEventListener("scroll", this.onScroll, { passive: true })
    window.addEventListener(this.resizeEvent, this.onResize)
    document.fonts?.ready.then(() => this.running && this.resize())
    this.reducedQuery = window.matchMedia(REDUCED_QUERY)
    this.reducedQuery.addEventListener("change", this.onResize)

    // Re-measure when the page height changes without a window resize
    // (late fonts, an FAQ item opening).
    this.lastBodyHeight = document.body.offsetHeight
    this.observer = new ResizeObserver(() => {
      const height = document.body.offsetHeight
      if (height === this.lastBodyHeight) return
      this.lastBodyHeight = height
      this.onResize()
    })
    this.observer.observe(document.body)
  }

  stop() {
    this.running = false
    window.removeEventListener("scroll", this.onScroll)
    window.removeEventListener(this.resizeEvent, this.onResize)
    this.reducedQuery?.removeEventListener("change", this.onResize)
    window.clearTimeout(this.resizeTimer)
    this.observer?.disconnect()
    this.observer = null
  }

  /** Touch devices fire `resize` whenever the URL bar moves. Ignore that. */
  private get resizeEvent() {
    const ua = navigator.userAgent.toLowerCase()
    const isTouch =
      /mobi|android|tablet|ipad|iphone/.test(ua) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
    return isTouch ? "orientationchange" : "resize"
  }

  private onScroll = () => {
    this.frame.s = window.scrollY
    if (this.ticking) return
    this.ticking = true
    requestAnimationFrame(() => {
      this.render()
      this.ticking = false
    })
  }

  private onResize = () => {
    window.clearTimeout(this.resizeTimer)
    this.resizeTimer = window.setTimeout(
      () => requestAnimationFrame(() => this.running && this.resize()),
      RESIZE_DELAY,
    )
  }

  private resize() {
    const frame = this.frame
    frame.s = window.scrollY
    frame.w = window.innerWidth
    frame.h = window.innerHeight
    frame.isMobile = window.matchMedia(MOBILE_QUERY).matches
    frame.reduced = window.matchMedia(REDUCED_QUERY).matches

    // The phone stage switches between vw and vh sizing. This has to be
    // settled before anything else is measured.
    const shim = document.querySelector<HTMLElement>("[data-phone-shim]")
    const hasShim = !!shim && shim.offsetHeight > 0
    const root = document.documentElement
    root.classList.toggle("shim-not-null", hasShim)
    root.classList.toggle("shim-null", !hasShim)

    for (const mod of this.modules) mod.resize?.(frame)
    this.render()
  }

  private render() {
    for (const mod of this.modules) mod.render(this.frame)
  }
}

const ScrollEngineContext = React.createContext<ScrollEngine | null>(null)

export function ScrollEngineProvider({
  children,
}: {
  children: React.ReactNode
}) {
  const [engine] = React.useState(() => new ScrollEngine())

  // Runs after every child effect, so all modules are registered by now.
  React.useEffect(() => {
    engine.start()
    return () => engine.stop()
  }, [engine])

  return <ScrollEngineContext value={engine}>{children}</ScrollEngineContext>
}

/**
 * Register a scroll module for the lifetime of the component.
 * `create` runs once on mount, after refs are attached.
 */
export function useScrollModule(create: () => ScrollModule) {
  const engine = React.useContext(ScrollEngineContext)
  const createRef = React.useRef(create)

  React.useEffect(() => {
    if (!engine) return
    const mod = createRef.current()
    engine.add(mod)
    return () => engine.remove(mod)
  }, [engine])
}

/** Page offset of an element's top edge. */
export const pageTop = (el: Element, frame: Frame) =>
  el.getBoundingClientRect().top + frame.s
