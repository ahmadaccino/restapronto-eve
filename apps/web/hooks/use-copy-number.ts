import * as React from "react"

import { site } from "@/config/site"

const SHOWN_FOR = 2600

/**
 * Copy the number people add to their group chat and show it for a moment.
 *
 * `label` is the number while it is showing, with "copied" only when the
 * copy really happened. Without clipboard access (an insecure origin, a
 * denied permission) the number is still shown so it can be typed by hand.
 */
export function useCopyNumber() {
  const [status, setStatus] = React.useState<"idle" | "copied" | "shown">("idle")
  const timer = React.useRef(0)

  React.useEffect(() => () => window.clearTimeout(timer.current), [])

  const copy = React.useCallback(async () => {
    let next: "copied" | "shown" = "shown"
    try {
      await navigator.clipboard.writeText(site.number)
      next = "copied"
    } catch {
      // Fall through and just show the number.
    }
    setStatus(next)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setStatus("idle"), SHOWN_FOR)
  }, [])

  const label =
    status === "copied"
      ? `${site.number} copied`
      : status === "shown"
        ? site.number
        : null

  return { copied: status === "copied", label, copy }
}
