import { create } from 'zustand'
import type { ParsedSvg } from './lib/svg'
import type { ActiveProfile, ProjectDoc } from '@shared/projects'
import type { ImageAsset } from '@shared/image'
import type { NestSummary } from './lib/nesting/run'
import type { Strategy } from './lib/nesting/nest'
import { boxesOverlap, rotatedAabb, shiftInto, unionBox, usableArea, round, type Box } from './lib/geometry'

export type Screen = 'prepare' | 'materials' | 'cut' | 'files' | 'library'
export interface NestingState {
  strategy: Strategy
  running: boolean
  progress: string
  result: NestSummary | null
  /** Positions avant imbrication, pour revenir en arrière. */
  before: Record<string, { x: number; y: number; rotation: number }> | null
}

export type Tool = 'select' | 'hand'

export type { ActiveProfile }

/** Projet en cours d'édition. id = null tant qu'il n'a jamais été enregistré. */
export interface ProjectInfo {
  id: number | null
  uuid: string
  name: string
  createdAt: string
  /** Révision lue à l'ouverture / à la dernière sauvegarde. */
  revision: number
  dirty: boolean
  savedAt: string | null
}

export const newProjectInfo = (): ProjectInfo => ({ id: null, uuid: crypto.randomUUID(), name: 'Sans titre', createdAt: new Date().toISOString(), revision: 0, dirty: false, savedAt: null })

export interface LaserElement {
  id: string
  name: string
  markup: string
  viewBox: { x: number; y: number; w: number; h: number }
  /** Position (mm) du coin haut-gauche de la boîte non pivotée. */
  x: number
  y: number
  w: number
  h: number
  /** Degrés, autour du centre. */
  rotation: number
  /** Découper le contour ou graver la forme (G-code, phase 7). */
  operation: 'cut' | 'engrave'
  visible: boolean
  /** Photo à graver en trame : le markup n'est alors qu'un cadre de remplacement (contour, alignement, imbrication). */
  image?: ImageAsset
}

export interface MaterialSheet {
  width: number
  height: number
  margin: number
  spacing: number
}

export interface Toast {
  id: number
  kind: 'info' | 'success' | 'warn' | 'error'
  text: string
}

interface Snapshot {
  elements: LaserElement[]
  selectedIds: string[]
}

interface State extends Snapshot {
  screen: Screen
  tool: Tool
  machine: { width: number; height: number }
  sheet: MaterialSheet
  toasts: Toast[]
  activeProfile: ActiveProfile | null
  project: ProjectInfo
  nesting: NestingState
  past: Snapshot[]
  future: Snapshot[]

  setActiveProfile: (a: ActiveProfile | null) => void
  setProject: (p: Partial<ProjectInfo>) => void
  setNesting: (p: Partial<NestingState>) => void
  /** Remplace tout le travail courant par un document (ouverture, nouveau projet, récupération). */
  loadDoc: (doc: ProjectDoc | null, id?: number | null, dirty?: boolean) => void
  setScreen: (s: Screen) => void
  setTool: (t: Tool) => void
  setMachine: (m: { width: number; height: number }) => void
  setSheet: (patch: Partial<MaterialSheet>) => void
  notify: (kind: Toast['kind'], text: string) => void
  dismissToast: (id: number) => void

  /** À appeler une fois au début d'un geste (déplacement, redimensionnement…) pour l'annulation. */
  checkpoint: () => void
  undo: () => void
  redo: () => void

  addSvgs: (items: ParsedSvg[]) => void
  /** Ajoute une photo à graver, à la largeur demandée (mm), proportions conservées. */
  addImage: (asset: ImageAsset, name: string, widthMm: number) => string | null
  select: (ids: string[], additive?: boolean) => void
  patch: (id: string, p: Partial<LaserElement>) => void
  patchMany: (patches: Record<string, Partial<LaserElement>>) => void
  remove: (ids: string[]) => void
  duplicate: (ids: string[]) => void
  toggleVisible: (id: string) => void
  align: (mode: AlignMode) => void
}

export type AlignMode = 'left' | 'centerH' | 'right' | 'top' | 'centerV' | 'bottom' | 'distH' | 'distV'

let uid = 0
const newId = (): string => `el-${Date.now().toString(36)}-${(uid++).toString(36)}`
let toastId = 0

export const MAX_HISTORY = 100

/** La plaque est ancrée au coin (0,0) de la zone machine. */
export const sheetArea = (s: MaterialSheet): Box => usableArea({ x: 0, y: 0, ...s })
export const elementBox = (e: LaserElement): Box => rotatedAabb(e)

function findFreeSpot(w: number, h: number, area: Box, others: Box[], gap: number): { x: number; y: number } | null {
  const step = 5
  for (let y = area.y; y + h <= area.y + area.h + 1e-6; y += step) {
    for (let x = area.x; x + w <= area.x + area.w + 1e-6; x += step) {
      const cand = { x, y, w, h }
      if (!others.some((o) => boxesOverlap(cand, o, gap))) return { x, y }
    }
  }
  return null
}

export const useStore = create<State>((set, get) => {
  const snap = (): Snapshot => ({ elements: get().elements, selectedIds: get().selectedIds })
  const commit = (): void =>
    set((s) => ({ past: [...s.past.slice(-MAX_HISTORY + 1), snap()], future: [] }))

  return {
    screen: 'prepare',
    tool: 'select',
    machine: { width: 400, height: 415 },
    sheet: { width: 300, height: 200, margin: 5, spacing: 5 },
    elements: [],
    selectedIds: [],
    toasts: [],
    activeProfile: null,
    project: newProjectInfo(),
    nesting: { strategy: 'material', running: false, progress: '', result: null, before: null },
    past: [],
    future: [],

    setActiveProfile: (activeProfile) => set({ activeProfile }),
    setProject: (p) => set((s) => ({ project: { ...s.project, ...p } })),
    setNesting: (p) => set((s) => ({ nesting: { ...s.nesting, ...p } })),
    loadDoc: (doc, id = null, dirty = false) =>
      set((s) => ({
        elements: doc ? doc.elements : [],
        selectedIds: [],
        sheet: doc ? doc.sheet : s.sheet,
        machine: doc ? doc.machine : s.machine,
        activeProfile: doc ? doc.material : s.activeProfile,
        past: [],
        future: [],
        nesting: { ...s.nesting, running: false, progress: '', result: null, before: null },
        project: doc ? { id, uuid: doc.uuid, name: doc.name, createdAt: doc.createdAt, revision: doc.revision, dirty, savedAt: dirty ? null : doc.modifiedAt } : newProjectInfo()
      })),
    setScreen: (screen) => set({ screen }),
    setTool: (tool) => set({ tool }),
    setMachine: (machine) => set({ machine }),
    setSheet: (p) => {
      commit()
      set((s) => ({ sheet: { ...s.sheet, ...p } }))
    },
    notify: (kind, text) => {
      const id = ++toastId
      set((s) => ({ toasts: [...s.toasts.slice(-3), { id, kind, text }] }))
      setTimeout(() => get().dismissToast(id), kind === 'error' || kind === 'warn' ? 6000 : 3500)
    },
    dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

    checkpoint: commit,
    undo: () => {
      const { past } = get()
      if (!past.length) return
      const prev = past[past.length - 1]
      set((s) => ({ past: past.slice(0, -1), future: [snap(), ...s.future], ...prev }))
    },
    redo: () => {
      const { future } = get()
      if (!future.length) return
      const next = future[0]
      set((s) => ({ future: future.slice(1), past: [...s.past, snap()], ...next }))
    },

    addSvgs: (items) => {
      if (!items.length) return
      commit()
      const { sheet, notify } = get()
      const area = sheetArea(sheet)
      const added: LaserElement[] = []
      let all = [...get().elements]
      for (const it of items) {
        let w = it.widthMm
        let h = it.heightMm
        if (w > area.w || h > area.h) {
          const k = Math.min(area.w / w, area.h / h)
          notify('warn', `« ${it.name} » dépasse la plaque : réduit à ${round(k * 100, 0)} % (${round(w * k, 1)} × ${round(h * k, 1)} mm).`)
          w *= k
          h *= k
        }
        const boxes = all.filter((e) => e.visible).map(elementBox)
        const spot = findFreeSpot(w, h, area, boxes, sheet.spacing)
        if (!spot) notify('warn', `Plus de place libre pour « ${it.name} » : placé en haut à gauche, à déplacer.`)
        const el: LaserElement = {
          id: newId(),
          name: it.name,
          markup: it.markup,
          viewBox: it.viewBox,
          x: spot?.x ?? area.x,
          y: spot?.y ?? area.y,
          w,
          h,
          rotation: 0,
          operation: 'cut',
          visible: true
        }
        added.push(el)
        all = [...all, el]
      }
      set({ elements: all, selectedIds: added.map((e) => e.id) })
    },

    addImage: (asset, name, widthMm) => {
      const { sheet, notify } = get()
      const area = sheetArea(sheet)
      const ratio = asset.source.heightPx / asset.source.widthPx
      let w = Math.max(1, widthMm)
      let h = w * ratio
      if (w > area.w || h > area.h) {
        const k = Math.min(area.w / w, area.h / h)
        w *= k
        h *= k
        notify('warn', `« ${name} » dépasse la plaque : réduite à ${round(w, 1)} × ${round(h, 1)} mm.`)
      }
      commit()
      const boxes = get().elements.filter((e) => e.visible).map(elementBox)
      const spot = findFreeSpot(w, h, area, boxes, sheet.spacing)
      if (!spot) notify('warn', `Plus de place libre pour « ${name} » : placée en haut à gauche, à déplacer.`)
      const pw = asset.source.widthPx, ph = asset.source.heightPx
      const el: LaserElement = {
        id: newId(),
        name,
        markup: `<rect x="0" y="0" width="${pw}" height="${ph}"/>`,
        viewBox: { x: 0, y: 0, w: pw, h: ph },
        x: spot?.x ?? area.x,
        y: spot?.y ?? area.y,
        w,
        h,
        rotation: 0,
        operation: 'engrave',
        visible: true,
        image: asset
      }
      set({ elements: [...get().elements, el], selectedIds: [el.id] })
      return el.id
    },

    select: (ids, additive) =>
      set((s) => ({
        selectedIds: additive ? Array.from(new Set([...s.selectedIds.filter((i) => !ids.includes(i)), ...ids.filter((i) => !s.selectedIds.includes(i))])) : ids
      })),

    patch: (id, p) => set((s) => ({ elements: s.elements.map((e) => (e.id === id ? { ...e, ...p } : e)) })),
    patchMany: (patches) =>
      set((s) => ({ elements: s.elements.map((e) => (patches[e.id] ? { ...e, ...patches[e.id] } : e)) })),

    remove: (ids) => {
      if (!ids.length) return
      commit()
      set((s) => ({ elements: s.elements.filter((e) => !ids.includes(e.id)), selectedIds: s.selectedIds.filter((i) => !ids.includes(i)) }))
    },

    duplicate: (ids) => {
      const src = get().elements.filter((e) => ids.includes(e.id))
      if (!src.length) return
      commit()
      const { sheet } = get()
      const area = sheetArea(sheet)
      const copies: LaserElement[] = []
      let all = [...get().elements]
      for (const e of src) {
        const b = elementBox(e)
        const others = all.filter((o) => o.visible).map(elementBox)
        const spot = findFreeSpot(b.w, b.h, area, others, sheet.spacing)
        const shift = spot ? { dx: spot.x - b.x, dy: spot.y - b.y } : { dx: 10, dy: 10 }
        const c: LaserElement = { ...e, id: newId(), name: copyName(e.name), x: e.x + shift.dx, y: e.y + shift.dy }
        const fix = shiftInto(elementBox(c), area)
        if (fix) {
          c.x += fix.dx
          c.y += fix.dy
        }
        copies.push(c)
        all = [...all, c]
      }
      set({ elements: all, selectedIds: copies.map((c) => c.id) })
    },

    toggleVisible: (id) => {
      commit()
      set((s) => ({ elements: s.elements.map((e) => (e.id === id ? { ...e, visible: !e.visible } : e)) }))
    },

    align: (mode) => {
      const { elements, selectedIds, sheet } = get()
      const sel = elements.filter((e) => selectedIds.includes(e.id))
      if (!sel.length) return
      const boxes = new Map(sel.map((e) => [e.id, elementBox(e)]))
      const ref: Box = sel.length === 1 ? sheetArea(sheet) : unionBox([...boxes.values()])!
      const patches: Record<string, Partial<LaserElement>> = {}
      const move = (e: LaserElement, dx: number, dy: number): void => {
        patches[e.id] = { x: round(e.x + dx, 3), y: round(e.y + dy, 3) }
      }
      if (mode === 'distH' || mode === 'distV') {
        if (sel.length < 3) return get().notify('info', 'Répartir demande au moins 3 éléments sélectionnés.')
        const horiz = mode === 'distH'
        const sorted = [...sel].sort((a, b) => (horiz ? boxes.get(a.id)!.x - boxes.get(b.id)!.x : boxes.get(a.id)!.y - boxes.get(b.id)!.y))
        const total = sorted.reduce((t, e) => t + (horiz ? boxes.get(e.id)!.w : boxes.get(e.id)!.h), 0)
        const gap = ((horiz ? ref.w : ref.h) - total) / (sorted.length - 1)
        let cursor = horiz ? ref.x : ref.y
        for (const e of sorted) {
          const b = boxes.get(e.id)!
          if (horiz) move(e, cursor - b.x, 0)
          else move(e, 0, cursor - b.y)
          cursor += (horiz ? b.w : b.h) + gap
        }
      } else {
        for (const e of sel) {
          const b = boxes.get(e.id)!
          if (mode === 'left') move(e, ref.x - b.x, 0)
          if (mode === 'right') move(e, ref.x + ref.w - (b.x + b.w), 0)
          if (mode === 'centerH') move(e, ref.x + ref.w / 2 - (b.x + b.w / 2), 0)
          if (mode === 'top') move(e, 0, ref.y - b.y)
          if (mode === 'bottom') move(e, 0, ref.y + ref.h - (b.y + b.h))
          if (mode === 'centerV') move(e, 0, ref.y + ref.h / 2 - (b.y + b.h / 2))
        }
      }
      commit()
      set((s) => ({ elements: s.elements.map((e) => (patches[e.id] ? { ...e, ...patches[e.id] } : e)) }))
    }
  }
})

function copyName(name: string): string {
  const m = /^(.*?)(?: \((\d+)\))?(\.svg)?$/i.exec(name)
  const base = m?.[1] ?? name
  const n = m?.[2] ? parseInt(m[2], 10) + 1 : 2
  return `${base} (${n})${m?.[3] ?? ''}`
}

/** Pourcentage de la plaque utilisable couvert par les boîtes englobantes (estimation, pas la surface réelle des tracés). */
export function usageEstimate(elements: LaserElement[], sheet: MaterialSheet): number {
  const area = sheetArea(sheet)
  const total = area.w * area.h
  if (total <= 0) return 0
  const used = elements.filter((e) => e.visible).reduce((t, e) => t + e.w * e.h, 0)
  return Math.min(100, (used / total) * 100)
}
