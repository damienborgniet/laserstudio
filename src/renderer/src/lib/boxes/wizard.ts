import { create } from 'zustand'
import { DEFAULT_BOX, normalizeBox, panelMarkup, polygonArea, type BoxParams, type BoxResult } from '@shared/boxes'
import { sheetArea, useStore } from '@/store'
import type { ParsedSvg } from '../svg'
import { runNesting } from '../nesting/run'

const KEY = 'laserstudio.box'

function load(): BoxParams {
  try {
    return normalizeBox(JSON.parse(localStorage.getItem(KEY) ?? 'null'))
  } catch {
    return DEFAULT_BOX
  }
}

interface BoxWizardState {
  open: boolean
  params: BoxParams
  show: () => void
  close: () => void
  set: (p: Partial<BoxParams>) => void
  reset: () => void
}

/** État de l'assistant de boîtes : les derniers réglages sont mémorisés d'une session à l'autre. */
export const useBoxWizard = create<BoxWizardState>((set, get) => {
  const save = (params: BoxParams): void => {
    set({ params })
    try {
      localStorage.setItem(KEY, JSON.stringify(params))
    } catch {
      /* stockage indisponible : les réglages restent en mémoire */
    }
  }
  return {
    open: false,
    params: load(),
    show: () => set({ open: true }),
    close: () => set({ open: false }),
    set: (p) => save(normalizeBox({ ...get().params, ...p })),
    reset: () => save(DEFAULT_BOX)
  }
})

export interface FitReport {
  /** Pièces qui ne rentrent pas dans la zone utilisable, même tournées d'un quart de tour. */
  tooBig: string[]
  /** Surface des pièces (mm²) et part de la zone utilisable. */
  area: number
  ratio: number
}

/** Vérifie que chaque pièce tient sur la plaque : une pièce réduite ne s'assemblerait plus, donc on refuse plutôt que de la réduire. */
export function fitReport(result: BoxResult, sheet: { width: number; height: number; margin: number }): FitReport {
  const aw = sheet.width - 2 * sheet.margin, ah = sheet.height - 2 * sheet.margin
  const tooBig = result.panels.filter((p) => !((p.bbox.w <= aw && p.bbox.h <= ah) || (p.bbox.h <= aw && p.bbox.w <= ah))).map((p) => p.name)
  const area = result.panels.reduce((s, p) => s + polygonArea(p.cut), 0)
  return { tooBig, area, ratio: aw > 0 && ah > 0 ? area / (aw * ah) : Infinity }
}

/** Ajoute les pièces de la boîte à la plaque, sans les redimensionner ; les range ensuite si demandé. */
export async function addBoxToSheet(result: BoxResult, autoNest: boolean): Promise<boolean> {
  const st = useStore.getState()
  if (result.errors.length || !result.panels.length) return false
  const rep = fitReport(result, st.sheet)
  if (rep.tooBig.length) {
    st.notify('error', `Plaque trop petite : ${rep.tooBig.join(', ')} ne tien${rep.tooBig.length > 1 ? 'nent' : 't'} pas.`)
    return false
  }
  const area = sheetArea(st.sheet)
  if (area.w <= 0 || area.h <= 0) {
    st.notify('error', 'La zone utilisable de la plaque est vide : réduisez la marge.')
    return false
  }
  const items: ParsedSvg[] = result.panels.map((p) => ({
    name: `Boîte · ${p.name}`,
    markup: panelMarkup(p),
    viewBox: { x: 0, y: 0, w: p.bbox.w, h: p.bbox.h },
    widthMm: p.bbox.w,
    heightMm: p.bbox.h
  }))
  st.addSvgs(items)
  if (autoNest) await runNesting('material')
  else st.notify('success', `${items.length} pièces de la boîte ajoutées à la plaque.`)
  return true
}
