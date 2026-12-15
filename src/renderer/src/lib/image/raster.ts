/**
 * Passage d'une photo placée sur la plaque à une grille de points laser, dans le repère de la plaque.
 * Navigateur uniquement (canvas). Le traitement lui-même (seuil, tramage…) est dans shared/image.ts.
 */
import { toBurn, type ImageAsset } from '@shared/image'
import type { LaserElement } from '@/store'

export interface Raster {
  cols: number
  rows: number
  /** Coin haut-gauche de la grille, en mm sur la plaque (Y vers le bas, comme à l'écran). */
  left: number
  top: number
  /** Distance entre deux points, en mm. */
  interval: number
  /** Niveaux de brûlure, ligne par ligne du haut vers le bas. */
  burn: Uint8Array
}

export const MAX_RASTER_CELLS = 12_000_000

const bitmaps = new Map<string, Promise<ImageBitmap>>()
/** Décode une image intégrée (mise en cache : la même source n'est décodée qu'une fois). */
export function loadBitmap(dataUrl: string): Promise<ImageBitmap> {
  let p = bitmaps.get(dataUrl)
  if (!p) {
    // <img> plutôt que fetch : la politique de sécurité (CSP) n'autorise pas fetch sur data:
    p = (async () => { const img = new Image(); img.src = dataUrl; await img.decode(); return createImageBitmap(img) })()
    bitmaps.set(dataUrl, p)
    if (bitmaps.size > 12) bitmaps.delete(bitmaps.keys().next().value as string)
  }
  return p
}

/** Boîte englobante (mm) d'un élément après rotation. */
export function rotatedBounds(el: Pick<LaserElement, 'x' | 'y' | 'w' | 'h' | 'rotation'>): { left: number; top: number; width: number; height: number } {
  const cx = el.x + el.w / 2, cy = el.y + el.h / 2
  const a = (el.rotation * Math.PI) / 180
  const c = Math.cos(a), s = Math.sin(a)
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const [dx, dy] of [[-el.w / 2, -el.h / 2], [el.w / 2, -el.h / 2], [el.w / 2, el.h / 2], [-el.w / 2, el.h / 2]]) {
    const x = cx + dx * c - dy * s, y = cy + dx * s + dy * c
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y)
  }
  return { left: minX, top: minY, width: maxX - minX, height: maxY - minY }
}

export class RasterError extends Error {}

/** Grille de points laser d'une photo placée (rotation comprise), à l'intervalle de gravure de ses réglages. */
export async function rasterizeElement(el: LaserElement): Promise<Raster> {
  const img = el.image as ImageAsset | undefined
  if (!img) throw new RasterError(`« ${el.name} » n'est pas une photo.`)
  const interval = img.settings.lineInterval
  const b = rotatedBounds(el)
  const cols = Math.max(1, Math.ceil(b.width / interval - 1e-9))
  const rows = Math.max(1, Math.ceil(b.height / interval - 1e-9))
  if (cols * rows > MAX_RASTER_CELLS) {
    throw new RasterError(`« ${el.name} » demande ${(cols * rows / 1e6).toFixed(1)} millions de points : augmentez l'intervalle de gravure ou réduisez l'image.`)
  }
  const bmp = await loadBitmap(img.source.dataUrl)
  const c = document.createElement('canvas')
  c.width = cols
  c.height = rows
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.imageSmoothingEnabled = true
  g.imageSmoothingQuality = 'high'
  g.setTransform(1 / interval, 0, 0, 1 / interval, -b.left / interval, -b.top / interval)
  g.translate(el.x + el.w / 2, el.y + el.h / 2)
  g.rotate((el.rotation * Math.PI) / 180)
  g.drawImage(bmp, -el.w / 2, -el.h / 2, el.w, el.h)
  const px = g.getImageData(0, 0, cols, rows).data
  return { cols, rows, left: b.left, top: b.top, interval, burn: toBurn(px, cols, rows, img.settings) }
}
