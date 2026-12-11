/**
 * Tiny motion toolkit used by the scroll engine.
 * Everything here is frame-rate independent and allocation free.
 */

export const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max)

/** Inverse lerp, clamped to 0..1. */
export const iLerp = (start: number, end: number, value: number) =>
  clamp((value - start) / (end - start), 0, 1)

export const lerp = (start: number, end: number, t: number) =>
  start * (1 - t) + end * t

/** Map `value` from one range onto another. Linear, clamped. */
export const remap = (
  inStart: number,
  inEnd: number,
  outStart: number,
  outEnd: number,
  value: number,
) => lerp(outStart, outEnd, iLerp(inStart, inEnd, value))

export const round = (value: number, decimals = 2) => {
  const factor = 10 ** decimals
  return Math.round(value * factor) / factor
}
