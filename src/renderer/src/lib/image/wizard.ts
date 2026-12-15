import { create } from 'zustand'
import { autoLevels, DEFAULT_IMAGE_SETTINGS, MAX_SOURCE_BYTES, MAX_SOURCE_SIDE, normalizeImageSettings, type ImageAsset } from '@shared/image'
import { useStore, type LaserElement } from '@/store'
import { loadBitmap } from './raster'
import { prepareSource } from './preview'

interface WizardState {
  open: boolean
  mode: 'new' | 'edit'
  elementId: string | null
  asset: ImageAsset | null
  widthMm: number
  openNew: (asset: ImageAsset, widthMm: number) => void
  openEdit: (el: LaserElement) => void
  close: () => void
}

export const useImageWizard = create<WizardState>((set) => ({
  open: false, mode: 'new', elementId: null, asset: null, widthMm: 100,
  openNew: (asset, widthMm) => set({ open: true, mode: 'new', elementId: null, asset, widthMm }),
  openEdit: (el) => el.image && set({ open: true, mode: 'edit', elementId: el.id, asset: el.image, widthMm: el.w }),
  close: () => set({ open: false, asset: null, elementId: null })
}))

export const IMAGE_FILE = /\.(png|jpe?g|webp|bmp|gif)$/i
export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/bmp,image/gif'

/** Lit une image choisie, la réduit et ouvre l'assistant avec des réglages automatiques de départ. */
export async function importImageFile(file: File): Promise<void> {
  const { notify, sheet } = useStore.getState()
  if (file.size > 60 * 1024 * 1024) return notify('error', `« ${file.name} » est trop lourd (plus de 60 Mo).`)
  try {
    let side = MAX_SOURCE_SIDE
    let source = await prepareSource(file, side)
    // un PNG de photo peut dépasser la limite du projet : on réduit jusqu'à ce que ce soit raisonnable
    while ((source.dataUrl.length * 3) / 4 > MAX_SOURCE_BYTES && side > 400) {
      side = Math.round(side * 0.75)
      source = await prepareSource(file, side)
    }
    const bmp = await loadBitmap(source.dataUrl)
    const c = document.createElement('canvas')
    const k = 160 / Math.max(bmp.width, bmp.height)
    c.width = Math.max(1, Math.round(bmp.width * k))
    c.height = Math.max(1, Math.round(bmp.height * k))
    const g = c.getContext('2d', { willReadFrequently: true })!
    g.drawImage(bmp, 0, 0, c.width, c.height)
    const auto = autoLevels(g.getImageData(0, 0, c.width, c.height).data)
    const ratio = source.heightPx / source.widthPx
    const area = { w: sheet.width - 2 * sheet.margin, h: sheet.height - 2 * sheet.margin }
    const widthMm = Math.max(10, Math.floor(Math.min(100, area.w, area.h / ratio)))
    useImageWizard.getState().openNew({ source, settings: normalizeImageSettings({ ...DEFAULT_IMAGE_SETTINGS, ...auto }) }, widthMm)
  } catch {
    notify('error', `Impossible de lire « ${file.name} » comme une image.`)
  }
}

/** Ouvre le sélecteur de fichiers pour une photo. */
export function pickImageFile(): void {
  const i = document.createElement('input')
  i.type = 'file'
  i.accept = IMAGE_ACCEPT
  i.onchange = () => { if (i.files?.[0]) void importImageFile(i.files[0]) }
  i.click()
}
