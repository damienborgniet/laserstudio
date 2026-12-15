export interface Box {
  x: number
  y: number
  w: number
  h: number
}

export interface Placed {
  x: number
  y: number
  w: number
  h: number
  rotation: number
}

const EPS = 1e-6
const rad = (deg: number): number => (deg * Math.PI) / 180

export const round = (v: number, digits = 2): number => {
  const f = 10 ** digits
  return Math.round(v * f) / f
}

/** Boîte englobante alignée sur les axes d'un élément après rotation autour de son centre. */
export function rotatedAabb(el: Placed): Box {
  const a = rad(el.rotation)
  const c = Math.abs(Math.cos(a))
  const s = Math.abs(Math.sin(a))
  const w = el.w * c + el.h * s
  const h = el.w * s + el.h * c
  const cx = el.x + el.w / 2
  const cy = el.y + el.h / 2
  return { x: cx - w / 2, y: cy - h / 2, w, h }
}

export function unionBox(boxes: Box[]): Box | null {
  if (boxes.length === 0) return null
  const x1 = Math.min(...boxes.map((b) => b.x))
  const y1 = Math.min(...boxes.map((b) => b.y))
  const x2 = Math.max(...boxes.map((b) => b.x + b.w))
  const y2 = Math.max(...boxes.map((b) => b.y + b.h))
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }
}

export function boxInside(inner: Box, outer: Box): boolean {
  return (
    inner.x >= outer.x - EPS &&
    inner.y >= outer.y - EPS &&
    inner.x + inner.w <= outer.x + outer.w + EPS &&
    inner.y + inner.h <= outer.y + outer.h + EPS
  )
}

export function boxesOverlap(a: Box, b: Box, gap = 0): boolean {
  return a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap
}

/**
 * Décalage (dx, dy) à appliquer à une boîte pour qu'elle reste dans `area`.
 * Renvoie null si la boîte est plus grande que la zone sur un axe.
 */
export function shiftInto(box: Box, area: Box): { dx: number; dy: number } | null {
  if (box.w > area.w + EPS || box.h > area.h + EPS) return null
  let dx = 0
  let dy = 0
  if (box.x < area.x) dx = area.x - box.x
  else if (box.x + box.w > area.x + area.w) dx = area.x + area.w - (box.x + box.w)
  if (box.y < area.y) dy = area.y - box.y
  else if (box.y + box.h > area.y + area.h) dy = area.y + area.h - (box.y + box.h)
  return { dx, dy }
}

/** Zone utilisable de la plaque (marge extérieure déduite), positionnée dans la zone machine. */
export function usableArea(mat: { x: number; y: number; width: number; height: number; margin: number }): Box {
  return {
    x: mat.x + mat.margin,
    y: mat.y + mat.margin,
    w: Math.max(0, mat.width - 2 * mat.margin),
    h: Math.max(0, mat.height - 2 * mat.margin)
  }
}

/** Pas « agréable » pour les graduations de règle. */
export function niceStep(pxPerMm: number, minPx = 60): number {
  const steps = [1, 2, 5, 10, 20, 50, 100, 200, 500]
  return steps.find((s) => s * pxPerMm >= minPx) ?? 500
}
