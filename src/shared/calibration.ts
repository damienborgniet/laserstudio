/**
 * Calibration caméra : correspondance entre l'image de la caméra et les coordonnées machine (mm).
 *
 * Modèle : une homographie (correction de perspective) entre le plan de la machine et l'image, calculée par moindres
 * carrés à partir d'au moins 4 points de référence. Les points d'image sont normalisés (0..1 dans le cadre vidéo), donc
 * la calibration reste valable si la résolution change sans changer le rapport largeur/hauteur.
 *
 * Limites à connaître (affichées à l'utilisateur) :
 *  - le plan calibré est celui où se trouvaient les points ; une matière épaisse ou surélevée est vue avec un décalage ;
 *  - la distorsion de l'objectif (grand-angle) n'est pas corrigée : l'erreur résiduelle indiquée la mesure ;
 *  - si la caméra ou la machine bouge, il faut recalibrer.
 * La caméra n'est jamais un dispositif de sécurité.
 */

export interface CalibPoint {
  /** Position dans l'image, normalisée (0..1, origine en haut à gauche). */
  u: number
  v: number
  /** Position machine correspondante (mm). */
  x: number
  y: number
}

export interface Adjust {
  /** Décalage de l'affichage (mm) et échelle (%) autour du centre : réglage manuel fin, sans effet sur la machine. */
  dx: number
  dy: number
  scalePct: number
}

export interface Calibration {
  version: 1
  cameraId: string
  cameraLabel: string
  /** Taille du cadre vidéo au moment de la calibration (pixels). */
  frame: { w: number; h: number }
  points: CalibPoint[]
  /** Homographie image normalisée → machine (mm), 9 valeurs en ligne, h[8] = 1. */
  h: number[]
  /** Erreur résiduelle sur les points de référence (mm). */
  rmsMm: number
  maxMm: number
  createdAt: string
  adjust: Adjust
}

export const MIN_POINTS = 4
export const MAX_POINTS = 12
export const NO_ADJUST: Adjust = { dx: 0, dy: 0, scalePct: 0 }

export class CalibrationError extends Error {}

type Mat3 = number[]

/** Résout A·x = b par élimination de Gauss avec pivot partiel. Renvoie null si le système est singulier. */
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length
  const M = A.map((row, i) => [...row, b[i]])
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r
    if (Math.abs(M[p][c]) < 1e-10) return null
    ;[M[c], M[p]] = [M[p], M[c]]
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c]
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]
    }
  }
  const x = new Array<number>(n).fill(0)
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n]
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k]
    x[r] = s / M[r][r]
  }
  return x
}

/** Applique une homographie à un point. Renvoie null si le point est à l'infini. */
export function applyH(h: Mat3, x: number, y: number): [number, number] | null {
  const w = h[6] * x + h[7] * y + h[8]
  if (Math.abs(w) < 1e-12) return null
  return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w]
}

export function invertH(h: Mat3): Mat3 | null {
  const [a, b, c, d, e, f, g, i, j] = h
  const A = e * j - f * i, B = -(d * j - f * g), C = d * i - e * g
  const det = a * A + b * B + c * C
  if (Math.abs(det) < 1e-14) return null
  const D = -(b * j - c * i), E = a * j - c * g, F = -(a * i - b * g)
  const G = b * f - c * e, H = -(a * f - c * d), I = a * e - b * d
  const inv = [A, D, G, B, E, H, C, F, I].map((v) => v / det)
  const s = inv[8]
  return Math.abs(s) < 1e-12 ? inv : inv.map((v) => v / s)
}

/** Homographie image normalisée → machine (mm) par moindres carrés. */
export function fitHomography(points: CalibPoint[]): Mat3 {
  if (points.length < MIN_POINTS) throw new CalibrationError(`Il faut au moins ${MIN_POINTS} points de référence.`)
  const S = 100 // les mm sont ramenés à des valeurs voisines de 1 pour la stabilité numérique
  const AtA: number[][] = Array.from({ length: 8 }, () => new Array<number>(8).fill(0))
  const Atb = new Array<number>(8).fill(0)
  const add = (row: number[], rhs: number): void => {
    for (let i = 0; i < 8; i++) {
      Atb[i] += row[i] * rhs
      for (let j = 0; j < 8; j++) AtA[i][j] += row[i] * row[j]
    }
  }
  for (const p of points) {
    const X = p.x / S, Y = p.y / S
    add([p.u, p.v, 1, 0, 0, 0, -X * p.u, -X * p.v], X)
    add([0, 0, 0, p.u, p.v, 1, -Y * p.u, -Y * p.v], Y)
  }
  const h = solve(AtA, Atb)
  if (!h) throw new CalibrationError('Les points de référence sont alignés ou trop proches : écartez-les (idéalement aux quatre coins de la zone).')
  const H = [h[0] * S, h[1] * S, h[2] * S, h[3] * S, h[4] * S, h[5] * S, h[6], h[7], 1]
  // Contrôle de validité : le dénominateur doit garder le même signe sur tout le cadre (pas de retournement de perspective).
  const ws = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([u, v]) => H[6] * u + H[7] * v + 1)
  if (!(ws.every((w) => w > 1e-6) || ws.every((w) => w < -1e-6))) throw new CalibrationError('Calibration incohérente (perspective impossible) : vérifiez l’ordre et la position des points cliqués.')
  return H
}

export interface FitResult {
  h: Mat3
  rmsMm: number
  maxMm: number
  /** Erreur de chaque point (mm), dans l'ordre des points. */
  errors: number[]
}

export function calibrate(points: CalibPoint[]): FitResult {
  for (const p of points) {
    if (![p.u, p.v, p.x, p.y].every(Number.isFinite) || p.u < 0 || p.u > 1 || p.v < 0 || p.v > 1) throw new CalibrationError('Point de référence invalide.')
  }
  const h = fitHomography(points)
  const errors = points.map((p) => {
    const m = applyH(h, p.u, p.v)
    return m ? Math.hypot(m[0] - p.x, m[1] - p.y) : Infinity
  })
  const rms = Math.sqrt(errors.reduce((s, e) => s + e * e, 0) / errors.length)
  return { h, rmsMm: rms, maxMm: Math.max(...errors), errors }
}

/** Image normalisée → machine (mm). */
export const imageToMachine = (c: Pick<Calibration, 'h'>, u: number, v: number): [number, number] | null => applyH(c.h, u, v)

/** Réglage manuel appliqué à un point machine (autour de `center`) avant de le projeter sur l'image. */
export function adjustPoint(p: [number, number], a: Adjust, center: [number, number]): [number, number] {
  const k = 1 + a.scalePct / 100
  return [center[0] + (p[0] - center[0]) * k + a.dx, center[1] + (p[1] - center[1]) * k + a.dy]
}

/** Machine (mm) → image normalisée, avec le réglage manuel. */
export function machineToImage(c: Pick<Calibration, 'h' | 'adjust'>, x: number, y: number, center: [number, number]): [number, number] | null {
  const inv = invertH(c.h)
  if (!inv) return null
  const q = adjustPoint([x, y], c.adjust, center)
  return applyH(inv, q[0], q[1])
}

/** Qualité lisible de la calibration d'après l'erreur résiduelle. */
export function quality(rmsMm: number): { label: string; ok: boolean } {
  if (rmsMm <= 1) return { label: 'Bonne', ok: true }
  if (rmsMm <= 3) return { label: 'Moyenne : vérifiez avant de vous y fier', ok: true }
  return { label: 'Faible : recalibrez avec des points plus précis', ok: false }
}
