/**
 * Imbrication automatique par grille d'occupation (nesting « raster »).
 *
 * Chaque pièce est rasterisée (cellules touchées par son contour ou son intérieur : jamais sous-estimée),
 * à chaque rotation autorisée. La grille de la plaque mémorise les cellules interdites : cellules des pièces
 * déjà posées, élargies de l'espacement demandé (distance exacte cellule à cellule). Une pièce est posée à la
 * première position libre en balayant de haut en bas puis de gauche à droite (« bottom-left »), en gardant
 * la rotation qui descend le moins. Plusieurs tentatives (ordres et pas de rotation différents) sont comparées.
 *
 * Garanties : aucun chevauchement, distance entre pièces ≥ espacement, boîte de chaque élément (rotation
 * comprise) dans la zone utilisable. Limites : les trous d'une pièce sont considérés pleins (rien n'est posé
 * dedans), et la précision est celle de la cellule (`cell`, souvent 0,5 mm).
 */
import type { Pt } from './outline'

export type Strategy = 'material' | 'time' | 'keep'

export interface NestPiece {
  id: string
  /** Dimensions de la boîte de l'élément (mm). */
  w: number
  h: number
  /** Rotation actuelle (degrés) ; les rotations testées s'y ajoutent. */
  rotation: number
  /** Contours en mm, relatifs au centre de la boîte, avant rotation. */
  rings: Pt[][]
  open: Pt[][]
  /** Surface réelle des contours extérieurs (mm²). */
  area: number
}

export interface NestParams {
  /** Zone utilisable (mm). L'origine est son coin haut-gauche. */
  width: number
  height: number
  spacing: number
  strategy: Strategy
  /** Durée maximale des tentatives supplémentaires (ms). */
  budgetMs?: number
  onProgress?: (done: number, total: number, label: string) => void
  isCancelled?: () => boolean
}

export interface Placement {
  id: string
  /** Centre de la boîte, relatif à la zone utilisable (mm). */
  cx: number
  cy: number
  /** Rotation absolue (degrés, 0–360). */
  rotation: number
}

export interface NestResult {
  placements: Placement[]
  unplaced: string[]
  usedArea: number
  /** Distance de déplacement à vide estimée entre pièces (mm), départ à l'origine. */
  travel: number
  attempts: number
  ms: number
  cell: number
  cancelled: boolean
}

interface Mask {
  cw: number
  ch: number
  /** Par ligne : [i0, i1, i0, i1, …] (cellules pleines, bornes incluses). */
  runs: Int32Array[]
  minx: number
  miny: number
  aabbW: number
  aabbH: number
  total: number
}

export const SAFETY_MM = 0.1
const rad = (d: number): number => (d * Math.PI) / 180
const norm360 = (d: number): number => ((d % 360) + 360) % 360
const yieldNow = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

/** Taille de cellule : ~0,5 mm sur une plaque courante, plus grosse sur une très grande plaque. */
export function cellSize(width: number, height: number): number {
  return Math.min(4, Math.max(0.5, Math.round(Math.sqrt((width * height) / 250000) * 10) / 10))
}

function rasterize(piece: NestPiece, totalDeg: number, c: number): Mask {
  const a = rad(totalDeg), cs = Math.cos(a), sn = Math.sin(a)
  const rot = (p: Pt): Pt => [p[0] * cs - p[1] * sn, p[0] * sn + p[1] * cs]
  const rings = piece.rings.map((r) => r.map(rot))
  const open = piece.open.map((r) => r.map(rot))
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity
  for (const poly of [...rings, ...open]) for (const [x, y] of poly) {
    if (x < minx) minx = x
    if (x > maxx) maxx = x
    if (y < miny) miny = y
    if (y > maxy) maxy = y
  }
  const ac = Math.abs(cs), as = Math.abs(sn)
  const aabbW = piece.w * ac + piece.h * as, aabbH = piece.w * as + piece.h * ac
  if (!Number.isFinite(minx)) return { cw: 0, ch: 0, runs: [], minx: 0, miny: 0, aabbW, aabbH, total: 0 }
  const cw = Math.floor((maxx - minx) / c) + 1, ch = Math.floor((maxy - miny) / c) + 1
  const g = new Uint8Array(cw * ch)
  const mark = (i: number, j: number): void => {
    if (i >= 0 && j >= 0 && i < cw && j < ch) g[j * cw + i] = 1
  }
  // Cellules traversées par un segment (parcours de grille exact).
  const trace = (p: Pt, q: Pt): void => {
    const u0 = (p[0] - minx) / c, v0 = (p[1] - miny) / c, u1 = (q[0] - minx) / c, v1 = (q[1] - miny) / c
    let i = Math.floor(u0), j = Math.floor(v0)
    const ie = Math.floor(u1), je = Math.floor(v1)
    mark(i, j)
    const dx = u1 - u0, dy = v1 - v0
    const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1
    let tx = dx !== 0 ? (dx > 0 ? i + 1 - u0 : u0 - i) / Math.abs(dx) : Infinity
    let ty = dy !== 0 ? (dy > 0 ? j + 1 - v0 : v0 - j) / Math.abs(dy) : Infinity
    const ddx = dx !== 0 ? 1 / Math.abs(dx) : Infinity, ddy = dy !== 0 ? 1 / Math.abs(dy) : Infinity
    let guard = Math.abs(ie - i) + Math.abs(je - j) + 4
    while ((i !== ie || j !== je) && guard-- > 0) {
      if (tx < ty) { i += sx; tx += ddx }
      else if (ty < tx) { j += sy; ty += ddy }
      else { mark(i + sx, j); mark(i, j + sy); i += sx; j += sy; tx += ddx; ty += ddy }
      mark(i, j)
    }
  }
  for (const r of rings) {
    for (let k = 0; k < r.length; k++) trace(r[k], r[(k + 1) % r.length])
    // Intérieur : centres de cellules à l'intérieur (parité).
    for (let j = 0; j < ch; j++) {
      const yc = miny + (j + 0.5) * c
      const xs: number[] = []
      for (let k = 0; k < r.length; k++) {
        const p = r[k], q = r[(k + 1) % r.length]
        if (p[1] <= yc !== q[1] <= yc) xs.push(p[0] + ((yc - p[1]) / (q[1] - p[1])) * (q[0] - p[0]))
      }
      xs.sort((u, v) => u - v)
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const i0 = Math.max(0, Math.ceil((xs[k] - minx) / c - 0.5)), i1 = Math.min(cw - 1, Math.floor((xs[k + 1] - minx) / c - 0.5))
        for (let i = i0; i <= i1; i++) g[j * cw + i] = 1
      }
    }
  }
  for (const r of open) for (let k = 0; k + 1 < r.length; k++) trace(r[k], r[k + 1])
  const runs: Int32Array[] = []
  let total = 0
  for (let j = 0; j < ch; j++) {
    const row: number[] = []
    let i = 0
    while (i < cw) {
      if (!g[j * cw + i]) { i++; continue }
      const s = i
      while (i < cw && g[j * cw + i]) i++
      row.push(s, i - 1)
      total += i - s
    }
    runs.push(Int32Array.from(row))
  }
  return { cw, ch, runs, minx, miny, aabbW, aabbH, total }
}

/** Demi-largeur du noyau d'élargissement par décalage vertical : distance exacte entre cellules ≤ espacement. */
function kernel(spacing: number, c: number): number[] {
  const R = Math.floor(spacing / c + 1e-9) + 1
  const ext: number[] = []
  for (let dy = 0; dy <= R; dy++) {
    const gy = Math.max(0, dy - 1) * c
    if (gy > spacing + 1e-9) break
    const hx = Math.sqrt(Math.max(0, spacing * spacing - gy * gy))
    ext.push(Math.floor(hx / c + 1e-9) + 1)
  }
  return ext
}

class Grid {
  readonly occ: Uint8Array
  constructor(readonly gw: number, readonly gh: number, private readonly ext: number[]) {
    this.occ = new Uint8Array(gw * gh)
  }
  /** -1 si la pièce tient en (px, py), sinon le décalage minimal à droite qui évite la cellule en collision. */
  fits(m: Mask, px: number, py: number): number {
    const { occ, gw } = this
    for (let j = 0; j < m.ch; j++) {
      const row = m.runs[j]
      const base = (py + j) * gw + px
      for (let r = 0; r < row.length; r += 2) {
        for (let i = row[r]; i <= row[r + 1]; i++) {
          if (occ[base + i]) {
            let q = i
            while (px + q < gw && occ[base + q]) q++
            return q - i
          }
        }
      }
    }
    return -1
  }
  /** Interdit la pièce élargie de l'espacement. */
  add(m: Mask, px: number, py: number): void {
    const { occ, gw, gh, ext } = this
    const R = ext.length - 1
    for (let j = 0; j < m.ch; j++) {
      const row = m.runs[j]
      for (let dy = -R; dy <= R; dy++) {
        const y = py + j + dy
        if (y < 0 || y >= gh) continue
        const e = ext[Math.abs(dy)]
        for (let r = 0; r < row.length; r += 2) {
          const a = Math.max(0, px + row[r] - e), b = Math.min(gw - 1, px + row[r + 1] + e)
          occ.fill(1, y * gw + a, y * gw + b + 1)
        }
      }
    }
  }
}

interface Attempt {
  label: string
  /** Pas de rotation (degrés) ajouté à la rotation actuelle, ou null pour ne rien tourner. */
  step: number | null
  order: (a: NestPiece, b: NestPiece) => number
}

const byArea = (a: NestPiece, b: NestPiece): number => b.area - a.area || Math.max(b.w, b.h) - Math.max(a.w, a.h)
const byLongSide = (a: NestPiece, b: NestPiece): number => Math.max(b.w, b.h) - Math.max(a.w, a.h) || b.area - a.area
const byHeight = (a: NestPiece, b: NestPiece): number => b.h - a.h || b.area - a.area
const byWidth = (a: NestPiece, b: NestPiece): number => b.w - a.w || b.area - a.area

function attemptsFor(s: Strategy): Attempt[] {
  if (s === 'keep') return [
    { label: 'orientations conservées', step: null, order: byArea },
    { label: 'orientations conservées (grandes pièces d’abord)', step: null, order: byLongSide },
    { label: 'orientations conservées (par hauteur)', step: null, order: byHeight }
  ]
  if (s === 'time') return [
    { label: 'quarts de tour, par surface', step: 90, order: byArea },
    { label: 'quarts de tour, par hauteur', step: 90, order: byHeight },
    { label: 'quarts de tour, par largeur', step: 90, order: byWidth }
  ]
  return [
    { label: 'quarts de tour', step: 90, order: byArea },
    { label: 'rotations de 45°', step: 45, order: byLongSide },
    { label: 'rotations de 15°', step: 15, order: byArea }
  ]
}

function travelOf(centers: Array<[number, number]>): number {
  const left = [...centers]
  let x = 0, y = 0, d = 0
  while (left.length) {
    let bi = 0, bd = Infinity
    left.forEach((p, i) => {
      const dd = Math.hypot(p[0] - x, p[1] - y)
      if (dd < bd) { bd = dd; bi = i }
    })
    d += bd
    ;[x, y] = left[bi]
    left.splice(bi, 1)
  }
  return d
}

export async function nest(pieces: NestPiece[], p: NestParams): Promise<NestResult> {
  const t0 = performance.now()
  const c = cellSize(p.width, p.height)
  const gw = Math.floor(p.width / c), gh = Math.floor(p.height / c)
  // Marge de 0,1 mm : absorbe l'aplatissement des courbes (tolérance de 0,02 mm) et les arrondis.
  const ext = kernel(p.spacing + SAFETY_MM, c)
  const budget = p.budgetMs ?? 8000
  const masks = new Map<string, Mask>()
  const maskOf = (pc: NestPiece, deg: number): Mask => {
    const k = `${pc.id}@${deg}`
    let m = masks.get(k)
    if (!m) { m = rasterize(pc, deg, c); masks.set(k, m) }
    return m
  }
  const attempts = attemptsFor(p.strategy)
  let best: { placements: Placement[]; unplaced: string[]; used: number; extent: number; travel: number } | null = null
  let done = 0
  let lastYield = performance.now()

  for (let ai = 0; ai < attempts.length; ai++) {
    const at = attempts[ai]
    if (ai > 0 && (performance.now() - t0 > budget || p.isCancelled?.())) break
    p.onProgress?.(ai, attempts.length, at.label)
    const grid = new Grid(gw, gh, ext)
    const placements: Placement[] = []
    const unplaced: string[] = []
    let used = 0, right = 0, bottom = 0
    const angles = at.step === null ? [0] : Array.from({ length: Math.round(360 / at.step) }, (_, k) => k * at.step!)
    for (const pc of [...pieces].sort(at.order)) {
      if (performance.now() - lastYield > 25) { await yieldNow(); lastYield = performance.now() }
      let win: { px: number; py: number; m: Mask; deg: number } | null = null
      for (const da of angles) {
        const deg = norm360(pc.rotation + da)
        const m = maskOf(pc, deg)
        if (m.total === 0 || m.cw > gw || m.ch > gh) continue
        // La boîte de l'élément (tournée) doit aussi rester dans la zone utilisable.
        const x0 = Math.max(0, Math.ceil((m.minx + m.aabbW / 2 + 0.002) / c)), x1 = Math.min(gw - m.cw, Math.floor((p.width + m.minx - m.aabbW / 2 - 0.002) / c))
        const y0 = Math.max(0, Math.ceil((m.miny + m.aabbH / 2 + 0.002) / c)), y1 = Math.min(gh - m.ch, Math.floor((p.height + m.miny - m.aabbH / 2 - 0.002) / c))
        if (x1 < x0 || y1 < y0) continue
        const limit = win ? win.py + win.m.ch : Infinity
        search: for (let py = y0; py <= y1 && py + m.ch <= limit; py++) {
          for (let px = x0; px <= x1; ) {
            const s = grid.fits(m, px, py)
            if (s < 0) {
              const b = py + m.ch
              if (!win || b < win.py + win.m.ch || (b === win.py + win.m.ch && px < win.px)) win = { px, py, m, deg }
              break search
            }
            px += s
          }
        }
      }
      if (!win) { unplaced.push(pc.id); continue }
      grid.add(win.m, win.px, win.py)
      placements.push({ id: pc.id, cx: win.px * c - win.m.minx, cy: win.py * c - win.m.miny, rotation: win.deg })
      used += pc.area
      right = Math.max(right, (win.px + win.m.cw) * c)
      bottom = Math.max(bottom, (win.py + win.m.ch) * c)
      done++
    }
    const travel = travelOf(placements.map((q) => [q.cx, q.cy]))
    const cand = { placements, unplaced, used, extent: right * bottom, travel }
    const better =
      !best ||
      cand.placements.length > best.placements.length ||
      (cand.placements.length === best.placements.length &&
        (p.strategy === 'time' ? cand.travel < best.travel - 1e-6 : cand.extent < best.extent - 1e-6))
    if (better) best = cand
    // Tout posé avec la stratégie « conserver » : inutile d'essayer d'autres ordres si c'est déjà très compact.
    if (p.isCancelled?.()) break
  }
  void done
  const r = best ?? { placements: [], unplaced: pieces.map((q) => q.id), used: 0, extent: 0, travel: 0 }
  return {
    placements: r.placements, unplaced: r.unplaced, usedArea: r.used, travel: r.travel,
    attempts: attempts.length, ms: performance.now() - t0, cell: c, cancelled: !!p.isCancelled?.()
  }
}

/** Surface réelle des contours extérieurs : les contours contenus dans un autre (trous) ne comptent pas. */
export function outerArea(rings: Pt[][]): number {
  const area = (r: Pt[]): number => {
    let s = 0
    for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1] }
    return Math.abs(s) / 2
  }
  const inside = (pt: Pt, r: Pt[]): boolean => {
    let ins = false
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      if (r[i][1] > pt[1] !== r[j][1] > pt[1] && pt[0] < ((r[j][0] - r[i][0]) * (pt[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) ins = !ins
    }
    return ins
  }
  let total = 0
  rings.forEach((r, i) => {
    if (!rings.some((o, k) => k !== i && area(o) > area(r) && inside(r[0], o))) total += area(r)
  })
  return total
}
