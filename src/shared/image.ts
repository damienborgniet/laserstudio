/**
 * Traitement d'image pour la gravure en trame (fonctions pures, sans dépendance au navigateur).
 *
 * Une image est convertie en « niveaux de brûlure » : 0 = rien à graver (blanc), 255 = brûlure maximale (noir).
 * Le calcul se fait à la résolution de la gravure (un pixel = un point laser), pour que le tramage reste net.
 */

export type ImageMode = 'threshold' | 'floyd' | 'atkinson' | 'ordered' | 'grayscale'

export const IMAGE_MODES: Array<{ id: ImageMode; label: string; hint: string }> = [
  { id: 'floyd', label: 'Tramage Floyd-Steinberg', hint: 'Nuances rendues par des points : le meilleur choix pour une photo.' },
  { id: 'atkinson', label: 'Tramage Atkinson', hint: 'Plus contrasté, hautes lumières plus claires : bien pour les visages et le bois clair.' },
  { id: 'ordered', label: 'Tramage ordonné (trame)', hint: 'Motif régulier, rendu « imprimé ». Rapide et propre.' },
  { id: 'threshold', label: 'Noir et blanc (seuil)', hint: 'Deux niveaux seulement : logos, dessins, texte.' },
  { id: 'grayscale', label: 'Niveaux de gris (puissance variable)', hint: 'La puissance varie avec la nuance. Dépend fortement du matériau : à tester sur une chute.' }
]

export interface ImageSettings {
  mode: ImageMode
  /** -100 à 100 */
  brightness: number
  /** -100 à 100 */
  contrast: number
  /** 0,3 à 3 (1 = neutre ; > 1 éclaircit les tons moyens) */
  gamma: number
  /** 0 à 255 : en mode seuil, les pixels plus sombres que cette valeur sont gravés. */
  threshold: number
  /** Graver les zones claires au lieu des zones sombres (négatif). */
  invert: boolean
  /** Distance entre deux lignes de gravure, en mm (0,03 à 1). */
  lineInterval: number
  /** Niveaux de puissance distincts en mode niveaux de gris (2 à 64) : moins de niveaux = programme plus court. */
  levels: number
  /** Puissance minimale appliquée aux points gravés en niveaux de gris, en % de la puissance du profil (0 à 80). */
  powerFloorPct: number
  /** Marge de lancement avant et après chaque ligne, en mm (0 à 10), pour que le laser soit à vitesse constante sur l'image. */
  overscan: number
}

export const DEFAULT_IMAGE_SETTINGS: ImageSettings = {
  mode: 'floyd',
  brightness: 0,
  contrast: 0,
  gamma: 1,
  threshold: 128,
  invert: false,
  lineInterval: 0.1,
  levels: 16,
  powerFloorPct: 0,
  overscan: 2
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))
const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d)

/** Valeurs bornées et complètes à partir de n'importe quel objet (projet rouvert, saisie…). */
export function normalizeImageSettings(raw: Partial<ImageSettings> | null | undefined): ImageSettings {
  const r = raw ?? {}
  const D = DEFAULT_IMAGE_SETTINGS
  return {
    mode: IMAGE_MODES.some((m) => m.id === r.mode) ? (r.mode as ImageMode) : D.mode,
    brightness: clamp(num(r.brightness, D.brightness), -100, 100),
    contrast: clamp(num(r.contrast, D.contrast), -100, 100),
    gamma: clamp(num(r.gamma, D.gamma), 0.3, 3),
    threshold: clamp(Math.round(num(r.threshold, D.threshold)), 0, 255),
    invert: Boolean(r.invert),
    lineInterval: clamp(num(r.lineInterval, D.lineInterval), 0.03, 1),
    levels: clamp(Math.round(num(r.levels, D.levels)), 2, 64),
    powerFloorPct: clamp(num(r.powerFloorPct, D.powerFloorPct), 0, 80),
    overscan: clamp(num(r.overscan, D.overscan), 0, 10)
  }
}

/** Image source conservée dans le projet : PNG en data URL, réduit à 2000 px au plus sur le grand côté. */
export interface ImageSource {
  dataUrl: string
  widthPx: number
  heightPx: number
  /** Nom du fichier d'origine, pour l'affichage. */
  fileName: string
}

export interface ImageAsset {
  source: ImageSource
  settings: ImageSettings
}

export const MAX_SOURCE_SIDE = 2000
export const MAX_SOURCE_BYTES = 12 * 1024 * 1024
export const PNG_DATA_URL = /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/

/** Matrice de Bayer 8×8, normalisée entre 0 et 1 (exclus). */
const BAYER8 = (() => {
  const b2 = [[0, 2], [3, 1]]
  let m = b2
  for (let n = 2; n < 8; n *= 2) {
    const s = n
    const next: number[][] = Array.from({ length: s * 2 }, () => new Array(s * 2).fill(0))
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const v = m[y][x] * 4
      next[y][x] = v
      next[y][x + s] = v + 2
      next[y + s][x] = v + 3
      next[y + s][x + s] = v + 1
    }
    m = next
  }
  return m.map((row) => row.map((v) => (v + 0.5) / 64))
})()

/**
 * Convertit des pixels RGBA en niveaux de brûlure (0 à 255).
 * Les pixels (presque) transparents ne brûlent jamais, même en mode négatif : ils sont hors de l'image.
 */
export function toBurn(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number, settings: ImageSettings): Uint8Array {
  const s = normalizeImageSettings(settings)
  const n = w * h
  const burn = new Float32Array(n)
  const mask = new Uint8Array(n)
  const contrastFactor = s.contrast >= 0 ? 1 / (1 - (s.contrast / 100) * 0.99) : 1 + s.contrast / 100
  const invGamma = 1 / s.gamma
  for (let i = 0; i < n; i++) {
    const a = rgba[i * 4 + 3] / 255
    mask[i] = a >= 0.5 ? 1 : 0
    // composition sur du blanc : un pixel semi-transparent est plus clair
    const r = rgba[i * 4] * a + 255 * (1 - a)
    const g = rgba[i * 4 + 1] * a + 255 * (1 - a)
    const b = rgba[i * 4 + 2] * a + 255 * (1 - a)
    let v = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
    v += s.brightness / 100
    v = (v - 0.5) * contrastFactor + 0.5
    v = clamp(v, 0, 1)
    v = Math.pow(v, invGamma)
    burn[i] = s.invert ? v : 1 - v
  }
  const out = new Uint8Array(n)

  if (s.mode === 'threshold') {
    // seuil exprimé sur la clarté : plus le seuil est haut, plus on grave
    const lim = 1 - s.threshold / 255
    for (let i = 0; i < n; i++) out[i] = mask[i] && burn[i] > lim ? 255 : 0
  } else if (s.mode === 'grayscale') {
    const steps = s.levels - 1
    for (let i = 0; i < n; i++) {
      if (!mask[i]) continue
      const q = Math.round(burn[i] * steps) / steps
      out[i] = Math.round(q * 255)
    }
  } else if (s.mode === 'ordered') {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x
      out[i] = mask[i] && burn[i] > BAYER8[y & 7][x & 7] ? 255 : 0
    }
  } else {
    // diffusion d'erreur avec parcours en serpentin (évite les motifs diagonaux)
    const atk = s.mode === 'atkinson'
    for (let y = 0; y < h; y++) {
      const ltr = y % 2 === 0
      for (let k = 0; k < w; k++) {
        const x = ltr ? k : w - 1 - k
        const i = y * w + x
        const old = burn[i]
        const nv = old >= 0.5 ? 1 : 0
        out[i] = mask[i] && nv ? 255 : 0
        const err = old - nv
        const dir = ltr ? 1 : -1
        const spread = (dx: number, dy: number, f: number): void => {
          const xx = x + dx * dir, yy = y + dy
          if (xx < 0 || xx >= w || yy >= h) return
          burn[yy * w + xx] += err * f
        }
        if (atk) {
          // Atkinson : 6/8 de l'erreur seulement est propagée (les hautes lumières restent propres)
          const f = 1 / 8
          spread(1, 0, f); spread(2, 0, f); spread(-1, 1, f); spread(0, 1, f); spread(1, 1, f); spread(0, 2, f)
        } else {
          spread(1, 0, 7 / 16); spread(-1, 1, 3 / 16); spread(0, 1, 5 / 16); spread(1, 1, 1 / 16)
        }
      }
    }
  }
  return out
}

/** Proportion (0 à 1) de la surface qui sera brûlée, en moyenne pondérée par le niveau. Sert à l'indication « densité ». */
export function burnCoverage(burn: Uint8Array): number {
  if (!burn.length) return 0
  let t = 0
  for (let i = 0; i < burn.length; i++) t += burn[i]
  return t / (burn.length * 255)
}

/** Une ligne de gravure : suite de segments [x0, x1) en pixels, avec le niveau de brûlure de chacun (> 0 seulement). */
export interface Run {
  x0: number
  x1: number
  level: number
}

/** Découpe une ligne de pixels en suites de niveau identique (les zéros ne sont pas renvoyés). */
export function rowRuns(burn: Uint8Array, w: number, y: number): Run[] {
  const runs: Run[] = []
  let x = 0
  const o = y * w
  while (x < w) {
    const lv = burn[o + x]
    if (!lv) { x++; continue }
    let e = x + 1
    while (e < w && burn[o + e] === lv) e++
    runs.push({ x0: x, x1: e, level: lv })
    x = e
  }
  return runs
}

/**
 * Réglage automatique : étire les tons entre les 2 % et 98 % de la luminosité de l'image (comme « niveaux auto »).
 * Renvoie une luminosité et un contraste à appliquer ; l'utilisateur peut les retoucher.
 */
export function autoLevels(rgba: Uint8ClampedArray | Uint8Array): { brightness: number; contrast: number } {
  const hist = new Uint32Array(256)
  let n = 0
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue
    hist[Math.round(0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2])]++
    n++
  }
  if (!n) return { brightness: 0, contrast: 0 }
  const at = (q: number): number => {
    let acc = 0
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= q * n) return v / 255 }
    return 1
  }
  const lo = at(0.02), hi = at(0.98)
  const span = Math.max(0.15, hi - lo)
  const factor = Math.min(4, 1 / span)
  const mid = (lo + hi) / 2
  const contrast = factor <= 1.001 ? 0 : clamp((1 - 1 / factor) / 0.99 * 100, 0, 100)
  const brightness = clamp((0.5 - mid) * 100, -60, 60)
  return { brightness: Math.round(brightness), contrast: Math.round(contrast) }
}
