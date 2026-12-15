import { useStore, sheetArea, type LaserElement } from '@/store'
import { round } from '../geometry'
import { extractOutline, type Pt } from './outline'
import { nest, outerArea, type NestPiece, type Strategy } from './nest'

export const STRATEGIES: Array<{ id: Strategy; label: string; hint: string }> = [
  { id: 'material', label: 'Économiser la matière', hint: 'Teste des rotations (90°, 45°, 15°) et garde la disposition la plus compacte.' },
  { id: 'time', label: 'Réduire le temps de coupe', hint: 'Quarts de tour uniquement ; garde la disposition qui minimise les déplacements à vide (estimation).' },
  { id: 'keep', label: 'Garder les orientations', hint: 'Aucune pièce n’est tournée : seules les positions changent.' }
]

export interface NestSummary {
  strategy: Strategy
  placed: number
  total: number
  unplaced: string[]
  /** Pièces dont le contour n'a pas pu être lu : leur rectangle a servi de forme. */
  approximated: string[]
  usedArea: number
  usableArea: number
  travel: number
  ms: number
  cell: number
}

type Snap = Record<string, { x: number; y: number; rotation: number }>

const FLATTEN_MM = 0.02

function toPiece(el: LaserElement): { piece: NestPiece; approx: boolean } {
  const sx = el.w / el.viewBox.w, sy = el.h / el.viewBox.h
  const o = extractOutline(el.markup, FLATTEN_MM / Math.min(sx, sy))
  const conv = (poly: Pt[]): Pt[] => poly.map(([x, y]) => [(x - el.viewBox.x) * sx - el.w / 2, (y - el.viewBox.y) * sy - el.h / 2] as Pt)
  let rings = o.rings.map(conv)
  const open = o.open.map(conv)
  const approx = rings.length === 0 && open.length === 0
  if (approx) rings = [[[-el.w / 2, -el.h / 2], [el.w / 2, -el.h / 2], [el.w / 2, el.h / 2], [-el.w / 2, el.h / 2]]]
  return { piece: { id: el.id, w: el.w, h: el.h, rotation: el.rotation, rings, open, area: outerArea(rings) }, approx }
}

let cancel = false
export const cancelNesting = (): void => {
  cancel = true
}

/** Lance l'imbrication sur les éléments visibles ; applique le résultat (annulable) et le résume dans le store. */
export async function runNesting(strategy: Strategy): Promise<void> {
  const st = useStore.getState()
  if (st.nesting.running) return
  const els = st.elements.filter((e) => e.visible)
  if (!els.length) return st.notify('info', 'Aucun élément visible à imbriquer.')
  const area = sheetArea(st.sheet)
  if (area.w <= 0 || area.h <= 0) return st.notify('error', 'La zone utilisable de la plaque est vide : réduisez la marge.')

  cancel = false
  st.setNesting({ running: true, progress: 'Analyse des contours…', strategy })
  await new Promise((r) => setTimeout(r, 30)) // laisse l'interface afficher l'état
  const items = els.map(toPiece)
  const before: Snap = Object.fromEntries(st.elements.map((e) => [e.id, { x: e.x, y: e.y, rotation: e.rotation }]))
  const res = await nest(items.map((i) => i.piece), {
    width: area.w, height: area.h, spacing: st.sheet.spacing, strategy,
    onProgress: (i, n, label) => useStore.getState().setNesting({ progress: `Tentative ${i + 1}/${n} · ${label}` }),
    isCancelled: () => cancel
  })

  const cur = useStore.getState()
  if (res.cancelled) {
    cur.setNesting({ running: false, progress: '' })
    return cur.notify('info', 'Imbrication annulée : aucune pièce déplacée.')
  }

  const byId = new Map(els.map((e) => [e.id, e]))
  const patches: Snap = {}
  for (const p of res.placements) {
    const e = byId.get(p.id)!
    patches[p.id] = { x: round(area.x + p.cx - e.w / 2, 3), y: round(area.y + p.cy - e.h / 2, 3), rotation: round(p.rotation, 3) }
  }
  // Pièces impossibles : rangées à droite de la plaque (en rouge, hors zone) plutôt que laissées au-dessus des autres.
  let parkY = 10
  const parkX = cur.sheet.width + 10
  for (const id of res.unplaced) {
    const e = byId.get(id)!
    if (parkX + e.w <= cur.machine.width && parkY + e.h <= cur.machine.height) {
      patches[id] = { x: parkX, y: parkY, rotation: e.rotation }
      parkY += e.h + 5
    }
  }
  cur.checkpoint()
  cur.patchMany(patches)
  useStore.setState({ selectedIds: [] })
  const summary: NestSummary = {
    strategy, placed: res.placements.length, total: els.length,
    unplaced: res.unplaced.map((id) => byId.get(id)!.name),
    approximated: items.filter((i) => i.approx).map((i) => byId.get(i.piece.id)!.name),
    usedArea: res.usedArea, usableArea: area.w * area.h, travel: res.travel, ms: res.ms, cell: res.cell
  }
  useStore.getState().setNesting({ running: false, progress: '', result: summary, before })
  if (summary.unplaced.length) cur.notify('warn', `${summary.unplaced.length} pièce(s) n'ont pas pu être placées : elles sont rangées à droite de la plaque.`)
  else cur.notify('success', `${summary.placed} pièce(s) disposées.`)
}

/** Remet les pièces dans la disposition d'avant l'imbrication. */
export function undoNesting(): void {
  const s = useStore.getState()
  const before = s.nesting.before
  if (!before) return
  s.checkpoint()
  s.patchMany(before)
  s.setNesting({ result: null, before: null })
  s.notify('info', 'Disposition précédente rétablie.')
}
