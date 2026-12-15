/** Aperçus d'une photo : simulation selon le matériau, carte des points laser, original. Navigateur uniquement. */
import { toBurn, type ImageAsset, type ImageSettings } from '@shared/image'
import { loadBitmap } from './raster'
import { shade, type MaterialLook } from './materialLook'

export type PreviewKind = 'simulation' | 'dots' | 'original'

export interface PreviewResult {
  url: string
  /** Taille de la grille calculée, en points. */
  cols: number
  rows: number
  /** Part moyenne de la surface gravée, 0 à 1. */
  coverage: number
}

/** Dessine l'aperçu à ≤ `maxSide` px, jamais plus fin que l'intervalle de gravure réel. */
export async function renderPreview(asset: ImageAsset, settings: ImageSettings, widthMm: number, look: MaterialLook, gain: number, kind: PreviewKind, maxSide = 760): Promise<PreviewResult> {
  const bmp = await loadBitmap(asset.source.dataUrl)
  const ratio = asset.source.heightPx / asset.source.widthPx
  const hMm = widthMm * ratio
  // points par mm : au plus la résolution réelle du laser
  const ppm = Math.min(maxSide / Math.max(widthMm, hMm), 1 / settings.lineInterval)
  const cols = Math.max(2, Math.round(widthMm * ppm))
  const rows = Math.max(2, Math.round(hMm * ppm))
  const c = document.createElement('canvas')
  c.width = cols
  c.height = rows
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.imageSmoothingQuality = 'high'
  g.drawImage(bmp, 0, 0, cols, rows)
  if (kind === 'original') return { url: c.toDataURL('image/png'), cols, rows, coverage: 0 }
  const src = g.getImageData(0, 0, cols, rows)
  const burn = toBurn(src.data, cols, rows, settings)
  const out = g.createImageData(cols, rows)
  let total = 0
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x
      const lv = burn[i]
      total += lv
      const o = i * 4
      if (kind === 'dots') {
        const v = 255 - lv
        out.data[o] = v; out.data[o + 1] = v; out.data[o + 2] = v
      } else {
        const [r, gg, b] = shade(look, lv, gain, x / ppm * 4, y / ppm * 4)
        out.data[o] = r; out.data[o + 1] = gg; out.data[o + 2] = b
      }
      out.data[o + 3] = 255
    }
  }
  g.putImageData(out, 0, 0)
  return { url: c.toDataURL('image/png'), cols, rows, coverage: total / (cols * rows * 255) }
}

/** Réduit une image choisie par l'utilisateur à ≤ 2000 px et la convertit en PNG intégrable au projet. */
export async function prepareSource(file: File, maxSide: number): Promise<ImageAsset['source']> {
  const bmp = await createImageBitmap(file)
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
  const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k))
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')!
  g.fillStyle = '#ffffff' // les transparences deviennent du blanc : rien à graver
  g.fillRect(0, 0, w, h)
  g.imageSmoothingQuality = 'high'
  g.drawImage(bmp, 0, 0, w, h)
  bmp.close()
  return { dataUrl: c.toDataURL('image/png'), widthPx: w, heightPx: h, fileName: file.name.slice(0, 200) }
}
