/**
 * Moteur de génération du G-code (découpe et gravure vectorielles).
 *
 * Sous-ensemble GRBL minimal et volontairement prudent : G21 (mm), G90 (absolu), G0/G1, M4 (puissance dynamique : le laser
 * s'éteint dès que la tête s'arrête), M5, M8/M9 (air assist, non vérifié sur le Falcon 2). Coordonnées de travail :
 * origine = coin avant gauche de la plaque, X vers la droite, Y vers l'arrière (voir lib/trace.ts).
 *
 * Ordre : gravure d'abord (la plaque ne bouge pas encore), puis découpe, trous avant contours extérieurs, au plus proche
 * voisin. Les passes répètent l'opération entière. Rien ici ne parle à la machine : le résultat est un texte et des
 * segments pour l'aperçu.
 */
import type { LaserElement, MaterialSheet } from '@/store'
import { isCuttingSet, isEngravingSet, type ActiveProfileLike } from './profile'
import { elementGeometry, type Stroke } from '../trace'
import { rowRuns } from '@shared/image'
import { rotatedAabb } from '../geometry'
import type { Raster } from '../image/raster'

export type SegmentKind = 'rapid' | 'cut' | 'engrave'
export interface Segment {
  x0: number
  y0: number
  x1: number
  y1: number
  kind: SegmentKind
  /** Numéro de passe (à partir de 1) pour les segments de travail, 0 pour les déplacements à vide. */
  pass: number
}

export interface GcodeInput {
  elements: LaserElement[]
  sheet: MaterialSheet
  profile: ActiveProfileLike | null
  /** Course de travail (mm) : réglages `$130`/`$131` du contrôleur si connus, sinon la zone machine configurée. */
  area: { width: number; height: number }
  /** Valeur S pour 100 % (réglage `$30`, 1000 par défaut). */
  sMax: number
  /** Vitesse des déplacements à vide (mm/min), pour l'estimation du temps. */
  rapidSpeed: number
  /** Grilles de points des photos à graver, par identifiant d'élément (calculées à part : elles demandent un canvas). */
  rasters?: Record<string, Raster>
  /** Mode laser du contrôleur (`$32`) : true = activé, false = désactivé, null/absent = inconnu. */
  laserMode?: boolean | null
}

export interface GcodeStats {
  cutLength: number
  engraveLength: number
  rapidLength: number
  cutPasses: number
  engravePasses: number
  /** Durée estimée (s) : longueur / vitesse, sans accélérations. Une estimation, pas une mesure. */
  estSeconds: number
  lineCount: number
  cutShapes: number
  engraveShapes: number
}

export interface GcodeResult {
  lines: string[]
  segments: Segment[]
  stats: GcodeStats
  warnings: string[]
  /** Raisons bloquantes : le programme ne doit pas être envoyé tant qu'elles existent. */
  errors: string[]
}

export const MAX_GCODE_LINES = 400_000
const CUT_TOL = 0.02
/** Débit utile d'une liaison à 115 200 bauds (8N1 : 10 bits par octet). */
const SERIAL_BYTES_PER_SECOND = 11520
const MIN_INTERVAL = 0.02

const fmt = (v: number): string => {
  const r = Math.round(v * 1000) / 1000
  return Object.is(r, -0) ? '0' : String(r)
}
const dist = (a: [number, number], b: [number, number]): number => Math.hypot(a[0] - b[0], a[1] - b[1])

function pointInRing(p: [number, number], ring: Stroke): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j]
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** Profondeur d'imbrication de chaque contour d'un même élément : 0 = extérieur, 1 = trou, 2 = îlot dans un trou… */
function depths(rings: Stroke[]): number[] {
  return rings.map((r, i) => rings.reduce((n, o, j) => (i !== j && pointInRing(r[0], o) ? n + 1 : n), 0))
}

/** Remplissage par lignes horizontales, règle pair-impair (trous respectés), aller-retour pour limiter les déplacements. */
export function hatch(rings: Stroke[], interval: number): Stroke[] {
  if (!rings.length) return []
  let ymin = Infinity, ymax = -Infinity
  for (const r of rings) for (const p of r) { ymin = Math.min(ymin, p[1]); ymax = Math.max(ymax, p[1]) }
  const out: Stroke[] = []
  let flip = false
  for (let y = ymin + interval / 2; y < ymax; y += interval) {
    const xs: number[] = []
    for (const r of rings) {
      for (let i = 0; i < r.length; i++) {
        const a = r[i], b = r[(i + 1) % r.length]
        if (a[1] === b[1]) continue
        if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]))
      }
    }
    xs.sort((p, q) => p - q)
    const row: Stroke[] = []
    for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > 1e-6) row.push([[xs[i], y], [xs[i + 1], y]])
    if (flip) row.reverse().forEach((s) => s.reverse())
    out.push(...row)
    flip = !flip
  }
  return out
}

/** Fait démarrer un contour fermé au sommet le plus proche de la position courante. */
function startNear(ring: Stroke, cur: [number, number]): Stroke {
  let bi = 0, bd = Infinity
  ring.forEach((p, i) => { const d = dist(p, cur); if (d < bd) { bd = d; bi = i } })
  const rot = [...ring.slice(bi), ...ring.slice(0, bi)]
  return [...rot, rot[0]]
}

interface Job {
  kind: 'cut' | 'engrave'
  /** Chemins fermés (rotation du point de départ permise) ou ouverts (dans ce sens). */
  items: Array<{ pts: Stroke; closed: boolean; depth: number }>
}

/** Ordonne : plus profond d'abord (trous avant extérieur), puis plus proche voisin depuis la position courante. */
function order(job: Job, start: [number, number]): { strokes: Stroke[]; end: [number, number] } {
  const left = job.items.slice()
  const strokes: Stroke[] = []
  let cur = start
  while (left.length) {
    const maxDepth = Math.max(...left.map((i) => i.depth))
    let bi = -1, bd = Infinity
    left.forEach((it, i) => {
      if (it.depth !== maxDepth) return
      const d = it.closed ? Math.min(...it.pts.map((p) => dist(p, cur))) : dist(it.pts[0], cur)
      if (d < bd) { bd = d; bi = i }
    })
    const [it] = left.splice(bi, 1)
    const s = it.closed ? startNear(it.pts, cur) : it.pts
    strokes.push(s)
    cur = s[s.length - 1]
  }
  return { strokes, end: cur }
}

export function generateGcode(inp: GcodeInput): GcodeResult {
  const warnings: string[] = []
  const errors: string[] = []
  const stats: GcodeStats = { cutLength: 0, engraveLength: 0, rapidLength: 0, cutPasses: 0, engravePasses: 0, estSeconds: 0, lineCount: 0, cutShapes: 0, engraveShapes: 0 }
  const lines: string[] = []
  const segments: Segment[] = []
  const els = inp.elements.filter((e) => e.visible)
  // Une pièce qui dépasse la plaque serait découpée dans le vide : on le signale (c'est le cas des pièces mises de côté par l'imbrication).
  const off = els.filter((e) => { const b = rotatedAabb(e); return b.x < -1e-6 || b.y < -1e-6 || b.x + b.w > inp.sheet.width + 1e-6 || b.y + b.h > inp.sheet.height + 1e-6 })
  if (off.length) warnings.push(`${off.length} pièce(s) dépassent de la plaque (${off.slice(0, 3).map((e) => e.name).join(', ')}${off.length > 3 ? '…' : ''}) : elles seraient découpées hors du matériau. Rentrez-les sur la plaque, masquez-les ou supprimez-les avant de lancer.`)
  const result = (): GcodeResult => ({ lines, segments, stats, warnings, errors })

  if (!els.length) { errors.push('Aucun élément visible : rien à générer.'); return result() }
  const prof = inp.profile?.profile
  const cutEls = els.filter((e) => e.operation !== 'engrave')
  const engEls = els.filter((e) => e.operation === 'engrave')
  if (!prof) { errors.push('Aucun profil de matériau choisi : puissance et vitesse inconnues (écran Matériaux, « Utiliser ce profil »).'); return result() }
  if (cutEls.length && !isCuttingSet(prof.cutting)) errors.push('Les réglages de découpe du profil (puissance, vitesse) ne sont pas renseignés.')
  if (engEls.length && !isEngravingSet(prof.engraving)) errors.push('Les réglages de gravure du profil (puissance, vitesse) ne sont pas renseignés.')
  if (errors.length) return result()
  if (!(inp.sMax > 0)) { errors.push('Valeur de puissance maximale ($30) invalide.'); return result() }

  const cutJob: Job = { kind: 'cut', items: [] }
  const engJob: Job = { kind: 'engrave', items: [] }
  const interval = Math.max(MIN_INTERVAL, prof.engraving.lineInterval || 0.1)
  if (engEls.length && prof.engraving.lineInterval < MIN_INTERVAL) warnings.push(`Intervalle de gravure trop fin : ramené à ${MIN_INTERVAL} mm.`)
  const imageEls = engEls.filter((e) => e.image)
  if (imageEls.length) {
    if (inp.laserMode === false) errors.push('La gravure de photos demande le mode laser du contrôleur ($32=1), qui est désactivé : la puissance ne suivrait pas les points. Activez-le depuis un logiciel de réglage, puis reconnectez.')
    else if (inp.laserMode == null) warnings.push('Mode laser du contrôleur ($32) non vérifié : la gravure de photos suppose $32=1 (puissance variable à chaque point). Connectez le laser pour le contrôler.')
    for (const e of imageEls) if (!inp.rasters?.[e.id]) errors.push(`La photo « ${e.name} » n'est pas encore préparée (calcul des points en cours ou impossible).`)
    if (errors.length) return result()
  }
  if (engEls.some((e) => !e.image) && prof.engraving.mode === 'image') warnings.push('Le mode « Image (trame) » concerne les photos : les formes vectorielles sont gravées en remplissage.')
  let approx = 0
  for (const el of els) {
    if (el.image) { stats.engraveShapes++; continue }
    const g = elementGeometry(el, inp.sheet, CUT_TOL)
    if (g.approximated) approx++
    if (el.operation === 'engrave') {
      engJob.items.push(...g.open.map((pts) => ({ pts, closed: false, depth: 0 })))
      if (prof.engraving.mode === 'line') {
        engJob.items.push(...g.rings.map((pts, i) => ({ pts, closed: true, depth: depths(g.rings)[i] })))
      } else {
        const h = hatch(g.rings, interval)
        engJob.items.push(...h.map((pts) => ({ pts, closed: false, depth: 0 })))
      }
      stats.engraveShapes++
    } else {
      const d = depths(g.rings)
      // Un trait ouvert à l'intérieur d'un contour (fentes d'une charnière souple) se coupe comme un trou, avant le contour extérieur.
      cutJob.items.push(...g.rings.map((pts, i) => ({ pts, closed: true, depth: d[i] })), ...g.open.map((pts) => ({ pts, closed: false, depth: g.rings.reduce((n, r) => (pointInRing(pts[0], r) ? n + 1 : n), 0) })))
      stats.cutShapes++
    }
  }
  if (approx) warnings.push(`${approx} pièce(s) sans contour lisible : leur rectangle est utilisé.`)

  const smax = inp.sMax
  const sOf = (pct: number): number => Math.max(1, Math.round((pct / 100) * smax))
  const air = cutEls.length > 0 && prof.cutting.airAssist
  lines.push('G21', 'G90')
  if (air) lines.push('M8')

  let cur: [number, number] = [0, 0]
  const emitJob = (job: Job, settings: { power: number; speed: number; passes: number }): void => {
    if (!job.items.length) return
    const passes = Math.max(1, Math.round(settings.passes || 1))
    const speed = Math.round(settings.speed)
    for (let pass = 1; pass <= passes; pass++) {
      const { strokes, end } = order(job, cur)
      let armed = false
      for (const st of strokes) {
        if (dist(cur, st[0]) > 1e-4) {
          lines.push(`G0 X${fmt(st[0][0])} Y${fmt(st[0][1])}`)
          segments.push({ x0: cur[0], y0: cur[1], x1: st[0][0], y1: st[0][1], kind: 'rapid', pass: 0 })
          stats.rapidLength += dist(cur, st[0])
        }
        let prev = st[0]
        for (let i = 1; i < st.length; i++) {
          const p = st[i]
          const d = dist(prev, p)
          if (d < 1e-4) continue
          // Le laser n'est armé (M4) qu'au premier tracé de la passe, après le déplacement d'approche ; F est réaffirmé à chaque passe.
          if (!armed) {
            lines.push(`M4 S${sOf(settings.power)}`)
            lines.push(`G1 X${fmt(p[0])} Y${fmt(p[1])} F${speed}`)
            armed = true
          } else lines.push(`G1 X${fmt(p[0])} Y${fmt(p[1])}`)
          segments.push({ x0: prev[0], y0: prev[1], x1: p[0], y1: p[1], kind: job.kind, pass })
          if (job.kind === 'cut') stats.cutLength += d
          else stats.engraveLength += d
          stats.estSeconds += (d / speed) * 60
          prev = p
        }
        cur = prev
      }
      cur = end
      lines.push('M5')
      if (lines.length > MAX_GCODE_LINES) { errors.push(`Programme trop long (plus de ${MAX_GCODE_LINES} lignes) : augmentez l'intervalle de gravure.`); return }
    }
    if (job.kind === 'cut') stats.cutPasses = passes
    else stats.engravePasses = passes
  }
  // Photos : ligne par ligne, laser éteint (M5) pendant chaque déplacement d'approche, puissance variable par point (M4 + S).
  const emitRaster = (el: LaserElement, r: Raster, settings: { power: number; speed: number; passes: number }): void => {
    const img = el.image!.settings
    const passes = Math.max(1, Math.round(settings.passes || 1))
    const speed = Math.round(settings.speed)
    const floor = img.powerFloorPct / 100
    const sFor = (level: number): number => sOf(settings.power * (floor + (1 - floor) * (level / 255)))
    const clampX = (x: number): number => Math.max(0, Math.min(inp.area.width, x))
    for (let pass = 1; pass <= passes; pass++) {
      let ltr = true
      for (let row = 0; row < r.rows; row++) {
        const runs = rowRuns(r.burn, r.cols, row)
        if (!runs.length) continue
        const y = inp.sheet.height - (r.top + (row + 0.5) * r.interval)
        const xOf = (c: number): number => r.left + c * r.interval
        const first = xOf(runs[0].x0), last = xOf(runs[runs.length - 1].x1)
        if (first < -1e-6 || last > inp.area.width + 1e-6) {
          errors.push(`La photo « ${el.name} » dépasse la zone de la machine (0 à ${inp.area.width} mm en X) : déplacez-la ou réduisez-la.`)
          return
        }
        const os = img.overscan
        const startX = clampX(ltr ? first - os : last + os)
        const endX = clampX(ltr ? last + os : first - os)
        const ordered = ltr ? runs : runs.slice().reverse()
        lines.push('M5')
        lines.push(`G0 X${fmt(startX)} Y${fmt(y)}`)
        segments.push({ x0: cur[0], y0: cur[1], x1: startX, y1: y, kind: 'rapid', pass: 0 })
        stats.rapidLength += dist(cur, [startX, y])
        const firstRun = ordered[0]
        lines.push(`M4 S${sFor(firstRun.level)}`)
        let x = startX
        let feedSet = false
        const go = (toX: number, s: number): void => {
          const nx = clampX(toX)
          if (Math.abs(nx - x) < 1e-6) return
          lines.push(`G1 X${fmt(nx)}${feedSet ? '' : ` F${speed}`} S${s}`)
          feedSet = true
          stats.estSeconds += (Math.abs(nx - x) / speed) * 60
          x = nx
        }
        for (const run of ordered) {
          const a = xOf(ltr ? run.x0 : run.x1), b = xOf(ltr ? run.x1 : run.x0)
          go(a, 0) // approche ou intervalle vide : laser à puissance nulle
          const s = sFor(run.level)
          const fromX = x
          go(b, s)
          const len = Math.abs(x - fromX)
          if (len > 0) {
            segments.push({ x0: fromX, y0: y, x1: x, y1: y, kind: 'engrave', pass })
            stats.engraveLength += len
          }
        }
        go(endX, 0)
        cur = [x, y]
        ltr = !ltr
        if (lines.length > MAX_GCODE_LINES) { errors.push(`Programme trop long (plus de ${MAX_GCODE_LINES} lignes) pour « ${el.name} » : augmentez l'intervalle de gravure, réduisez les niveaux de gris ou la taille de l'image.`); return }
      }
      lines.push('M5')
    }
    stats.engravePasses = Math.max(stats.engravePasses, passes)
  }
  for (const el of imageEls) { emitRaster(el, inp.rasters![el.id], prof.engraving); if (errors.length) return result() }
  emitJob(engJob, prof.engraving)
  emitJob(cutJob, prof.cutting)

  if (air) lines.push('M9')
  if (cur[0] !== 0 || cur[1] !== 0) {
    segments.push({ x0: cur[0], y0: cur[1], x1: 0, y1: 0, kind: 'rapid', pass: 0 })
    stats.rapidLength += dist(cur, [0, 0])
    lines.push('G0 X0 Y0')
  }
  stats.estSeconds += (stats.rapidLength / Math.max(1, inp.rapidSpeed)) * 60
  stats.lineCount = lines.length
  // Photos : un point par ligne de G-code. À 115 200 bauds (≈ 11 520 octets/s), l'envoi peut être plus lent que le mouvement :
  // la machine attend alors les lignes et la gravure ralentit. On le dit au lieu de promettre une durée irréaliste.
  if (imageEls.length) {
    const bytes = lines.reduce((n, l) => n + l.length + 1, 0)
    const serial = bytes / SERIAL_BYTES_PER_SECOND
    if (serial > stats.estSeconds * 1.05) {
      warnings.push(`La liaison série limite la vitesse : envoyer ${Math.round(bytes / 1000)} ko à 115 200 bauds prend au moins ${Math.ceil(serial / 60)} min, contre ${Math.ceil(stats.estSeconds / 60)} min de mouvement. Pour aller plus vite : intervalle plus grand, tramage ordonné ou seuil, image plus petite.`)
      stats.estSeconds = serial
    }
  }

  // Limites : tout point doit rester dans la course de travail.
  const eps = 1e-6
  let out = 0
  for (const s of segments) {
    if (s.x0 < -eps || s.y0 < -eps || s.x1 < -eps || s.y1 < -eps || s.x0 > inp.area.width + eps || s.x1 > inp.area.width + eps || s.y0 > inp.area.height + eps || s.y1 > inp.area.height + eps) out++
  }
  if (out) errors.push(`${out} déplacement(s) sortent de la zone de la machine (0 à ${inp.area.width} × 0 à ${inp.area.height} mm) : déplacez les pièces ou l'origine.`)
  if (!segments.some((s) => s.kind !== 'rapid')) errors.push('Rien à graver ni à découper dans les formes visibles.')
  return result()
}
