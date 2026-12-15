/**
 * Tracés de repérage : cadre de la plaque, cadre des pièces, contours des pièces.
 *
 * Convention de coordonnées (identique pour la future génération de G-code) :
 * l'origine de travail (X0 Y0) est le **coin avant gauche de la plaque**, c'est-à-dire son coin bas gauche à l'écran.
 * X va vers la droite, Y vers l'arrière de la machine (haut de l'écran) : X = x, Y = hauteur de la plaque − y.
 */
import type { LaserElement, MaterialSheet } from '@/store'
import { rotatedAabb, unionBox } from './geometry'
import { extractOutline, type Pt } from './nesting/outline'

export type Stroke = Array<[number, number]>

/** Tolérance d'aplatissement des courbes pour le repérage (mm) : inutile d'être plus fin que 0,1 mm. */
const TOL_MM = 0.1

export const toWork = (x: number, y: number, sheet: Pick<MaterialSheet, 'height'>): [number, number] => [round3(x), round3(sheet.height - y)]
const round3 = (v: number): number => Math.round(v * 1000) / 1000

const rect = (x0: number, y0: number, x1: number, y1: number, sheet: Pick<MaterialSheet, 'height'>): Stroke => {
  const c: Pt[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]
  return c.map(([x, y]) => toWork(x, y, sheet))
}

/** Rectangle de la plaque entière. */
export function sheetFrame(sheet: MaterialSheet): Stroke[] {
  return [rect(0, 0, sheet.width, sheet.height, sheet)]
}

/** Rectangle englobant toutes les pièces visibles (pivotées). Vide s'il n'y en a pas. */
export function piecesFrame(els: LaserElement[], sheet: MaterialSheet): Stroke[] {
  const b = unionBox(els.filter((e) => e.visible).map(rotatedAabb))
  return b ? [rect(b.x, b.y, b.x + b.w, b.y + b.h, sheet)] : []
}

/** Géométrie d'un élément en coordonnées de travail : contours fermés (sans point final répété) et tracés ouverts. */
export function elementGeometry(el: LaserElement, sheet: MaterialSheet, tolMm: number): { rings: Stroke[]; open: Stroke[]; approximated: boolean } {
  const sx = el.w / el.viewBox.w, sy = el.h / el.viewBox.h
  const o = extractOutline(el.markup, tolMm / Math.min(sx, sy))
  const a = (el.rotation * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a)
  const cx = el.x + el.w / 2, cy = el.y + el.h / 2
  const conv = (p: Pt): [number, number] => {
    const lx = (p[0] - el.viewBox.x) * sx - el.w / 2, ly = (p[1] - el.viewBox.y) * sy - el.h / 2
    return toWork(cx + lx * cos - ly * sin, cy + lx * sin + ly * cos, sheet)
  }
  const rings = o.rings.map((r) => r.map(conv))
  const open = o.open.map((r) => r.map(conv))
  if (!rings.length && !open.length) {
    const box: Pt[] = [[el.x, el.y], [el.x + el.w, el.y], [el.x + el.w, el.y + el.h], [el.x, el.y + el.h]]
    return { rings: [box.map(([x, y]) => toWork(x, y, sheet))], open: [], approximated: true }
  }
  return { rings, open, approximated: false }
}

/** Contours réels des pièces visibles (formes fermées et lignes), tels qu'ils seront découpés. */
export function contourStrokes(els: LaserElement[], sheet: MaterialSheet): { strokes: Stroke[]; approximated: number } {
  const strokes: Stroke[] = []
  let approximated = 0
  for (const el of els) {
    if (!el.visible) continue
    const g = elementGeometry(el, sheet, TOL_MM)
    if (g.approximated) approximated++
    strokes.push(...g.rings.map((r) => [...r, r[0]] as Stroke), ...g.open)
  }
  return { strokes, approximated }
}

/** Réordonne les tracés au plus proche voisin pour réduire les déplacements entre deux pièces. */
export function orderStrokes(strokes: Stroke[]): Stroke[] {
  const left = strokes.slice()
  const out: Stroke[] = []
  let cur: [number, number] = [0, 0]
  while (left.length) {
    let bi = 0, bd = Infinity
    left.forEach((s, i) => {
      const d = Math.hypot(s[0][0] - cur[0], s[0][1] - cur[1])
      if (d < bd) { bd = d; bi = i }
    })
    const [s] = left.splice(bi, 1)
    out.push(s)
    cur = s[s.length - 1]
  }
  return out
}

export const pointCount = (strokes: Stroke[]): number => strokes.reduce((n, s) => n + s.length, 0)

/** Longueur totale parcourue (mm), pour estimer la durée d'un tracé. */
export function pathLength(strokes: Stroke[]): number {
  let len = 0, cur: [number, number] = [0, 0]
  for (const s of strokes) {
    len += Math.hypot(s[0][0] - cur[0], s[0][1] - cur[1])
    for (let i = 1; i < s.length; i++) len += Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1])
    cur = s[s.length - 1]
  }
  return len
}
