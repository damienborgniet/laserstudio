import { rotatedAabb, shiftInto, type Box, type Placed } from './geometry'

/** Ramène l'élément dans la zone par translation ; null s'il est trop grand pour y tenir. */
export function fitInto(el: Placed, area: Box): { x: number; y: number } | null {
  const fix = shiftInto(rotatedAabb(el), area)
  return fix ? { x: el.x + fix.dx, y: el.y + fix.dy } : null
}

/** Nouvelle taille autour du centre, ou null si l'élément ne tient plus dans la zone. */
export function withSize(el: Placed, w: number, h: number, area: Box): Placed | null {
  if (!(w > 0.1) || !(h > 0.1)) return null
  const cx = el.x + el.w / 2
  const cy = el.y + el.h / 2
  const next = { ...el, w, h, x: cx - w / 2, y: cy - h / 2 }
  const pos = fitInto(next, area)
  return pos ? { ...next, ...pos } : null
}

export const normalizeAngle = (deg: number): number => {
  let a = ((deg % 360) + 360) % 360
  if (a > 180) a -= 360
  return a
}

/** Nouvelle rotation autour du centre, ou null si l'élément sortirait de la zone. */
export function withRotation(el: Placed, rotation: number, area: Box): Placed | null {
  const next = { ...el, rotation: normalizeAngle(rotation) }
  const pos = fitInto(next, area)
  return pos ? { ...next, ...pos } : null
}
