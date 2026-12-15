/**
 * Générateur de boîtes à assemblage par doigts (fonctions pures, sans dépendance au navigateur).
 *
 * Les pièces sont des polygones à angles droits, en millimètres, dans un repère mathématique (Y vers le haut) ; la
 * conversion en SVG (Y vers le bas) se fait à la sortie. Le fond (et le couvercle fermé) se place À L'INTÉRIEUR de
 * l'anneau des quatre parois : leurs languettes traversent l'épaisseur des parois dans des encoches ouvertes sur le bord.
 * Aux arêtes verticales, les parois latérales possèdent les segments pairs (dont les deux extrémités, le nombre de segments
 * étant impair) et les parois avant/arrière les segments impairs : aucun coin n'est revendiqué deux fois.
 *
 * Le trait de laser (kerf) est compensé en décalant le contour de kerf/2 vers l'extérieur : les languettes grossissent
 * et les encoches rétrécissent, ce qui donne un assemblage serré. Les valeurs par défaut sont des points de départ
 * géométriques, pas des mesures : un assemblage réel se règle sur une chute.
 */

export type Pt = [number, number]

export type LidType = 'none' | 'closed' | 'lip' | 'hinge'

export const LID_TYPES: Array<{ id: LidType; label: string; hint: string }> = [
  { id: 'none', label: 'Sans couvercle', hint: 'Boîte ouverte : quatre parois et un fond.' },
  { id: 'closed', label: 'Fermée (couvercle collé)', hint: 'Le couvercle s’assemble par doigts comme le fond. Fermeture définitive (ou découpée ensuite).' },
  { id: 'lip', label: 'Couvercle posé à rebord', hint: 'Une plaque pleine posée sur la boîte, avec un rebord intérieur qui la centre. Se retire librement.' },
  { id: 'hinge', label: 'Couvercle à charnière souple', hint: 'Couvercle relié à la paroi arrière par une zone fendue qui se plie (charnière vivante). Dépend fortement du matériau : à tester sur une chute.' }
]

export interface BoxParams {
  /** Les dimensions saisies sont celles du volume utile (intérieur) ou de l'encombrement (extérieur). */
  dimMode: 'inside' | 'outside'
  width: number
  depth: number
  height: number
  /** Épaisseur réelle du matériau (mm). */
  thickness: number
  /** Largeur du trait de laser (mm), compensée sur tous les contours. */
  kerf: number
  /** Largeur visée des doigts (mm). */
  fingerWidth: number
  lid: LidType
  /** Jeu autour du rebord d'un couvercle posé (mm). */
  lipClearance: number
  /** Charnière : longueur de la zone fendue (mm). */
  hingeZone: number
  /** Charnière : longueur d'une fente (mm). */
  slitLength: number
  /** Charnière : pont non coupé entre deux fentes d'une même rangée (mm). */
  slitGap: number
  /** Charnière : distance entre deux rangées de fentes (mm). */
  slitPitch: number
}

export const DEFAULT_BOX: BoxParams = {
  dimMode: 'inside',
  width: 100,
  depth: 70,
  height: 50,
  thickness: 3,
  kerf: 0.1,
  fingerWidth: 8,
  lid: 'lip',
  lipClearance: 0.3,
  hingeZone: 20,
  slitLength: 20,
  slitGap: 3,
  slitPitch: 1.5
}

export type PanelRole = 'front' | 'back' | 'left' | 'right' | 'base' | 'lid' | 'lip' | 'backHinge'

export interface BoxPanel {
  id: string
  role: PanelRole
  name: string
  /** Contour nominal (sans compensation du trait de laser), polygone à angles droits, sens trigonométrique. */
  outline: Pt[]
  /** Contour à découper (nominal décalé de kerf/2 vers l'extérieur). */
  cut: Pt[]
  /** Fentes de la charnière (traits ouverts, à découper). */
  slits: Array<[Pt, Pt]>
  /** Boîte englobante du contour à découper. */
  bbox: { x: number; y: number; w: number; h: number }
}

export interface BoxResult {
  outside: { w: number; d: number; h: number }
  inside: { w: number; d: number; h: number }
  /** Hauteur des parois latérales (mm). */
  wallHeight: number
  panels: BoxPanel[]
  warnings: string[]
  /** Raisons bloquantes : aucune pièce n'est produite. */
  errors: string[]
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))
const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d)

export function normalizeBox(raw: Partial<BoxParams> | null | undefined): BoxParams {
  const r = raw ?? {}
  const D = DEFAULT_BOX
  return {
    dimMode: r.dimMode === 'outside' ? 'outside' : 'inside',
    width: clamp(num(r.width, D.width), 1, 2000),
    depth: clamp(num(r.depth, D.depth), 1, 2000),
    height: clamp(num(r.height, D.height), 1, 2000),
    thickness: clamp(num(r.thickness, D.thickness), 0.5, 20),
    kerf: clamp(num(r.kerf, D.kerf), 0, 1),
    fingerWidth: clamp(num(r.fingerWidth, D.fingerWidth), 1, 100),
    lid: LID_TYPES.some((l) => l.id === r.lid) ? (r.lid as LidType) : D.lid,
    lipClearance: clamp(num(r.lipClearance, D.lipClearance), 0, 3),
    hingeZone: clamp(num(r.hingeZone, D.hingeZone), 5, 80),
    slitLength: clamp(num(r.slitLength, D.slitLength), 4, 80),
    slitGap: clamp(num(r.slitGap, D.slitGap), 0.5, 20),
    slitPitch: clamp(num(r.slitPitch, D.slitPitch), 0.5, 10)
  }
}

/** Nombre impair de segments le plus proche de len / fw (au moins 1) : les extrémités ont alors le même propriétaire. */
export function segmentCount(len: number, fw: number): number {
  const q = len / Math.max(fw, 0.1)
  let n = Math.round(q)
  if (n % 2 === 0) n = q > n ? n + 1 : n - 1
  return Math.max(1, n)
}

interface Feat { a: number; b: number; depth: number }

/** Intervalles des segments de parité donnée (0 = pairs, 1 = impairs) sur une arête de longueur `len`. */
function parityIntervals(len: number, n: number, parity: 0 | 1, from = 0): Array<[number, number]> {
  const sl = len / n
  const out: Array<[number, number]> = []
  for (let k = 0; k < n; k++) if (k % 2 === parity) out.push([from + k * sl, from + (k + 1) * sl])
  return out
}
const feats = (iv: Array<[number, number]>, depth: number): Feat[] => iv.map(([a, b]) => ({ a, b, depth }))

const same = (p: Pt, q: Pt): boolean => Math.abs(p[0] - q[0]) < 1e-9 && Math.abs(p[1] - q[1]) < 1e-9

/** Supprime les doublons et les points alignés : ne restent que les vrais coins. */
function clean(pts: Pt[]): Pt[] {
  let p = pts.filter((q, i) => !same(q, pts[(i + pts.length - 1) % pts.length]))
  let changed = true
  while (changed && p.length > 3) {
    changed = false
    for (let i = 0; i < p.length; i++) {
      const a = p[(i + p.length - 1) % p.length], b = p[i], c = p[(i + 1) % p.length]
      const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
      if (Math.abs(cross) < 1e-9) { p = p.filter((_, j) => j !== i); changed = true; break }
    }
  }
  return p
}

/**
 * Rectangle w × h dont chaque arête porte des languettes (depth < 0, vers l'extérieur) ou des encoches (depth > 0).
 * Les intervalles sont donnés dans le sens naturel : bas et haut de gauche à droite, droite et gauche de bas en haut.
 */
export function rectOutline(w: number, h: number, e: { bottom?: Feat[]; right?: Feat[]; top?: Feat[]; left?: Feat[] }): Pt[] {
  const pts: Pt[] = []
  walkEdge(pts, [0, 0], [1, 0], [0, 1], w, e.bottom, false)
  walkEdge(pts, [w, 0], [0, 1], [-1, 0], h, e.right, false)
  walkEdge(pts, [w, h], [-1, 0], [0, -1], w, e.top, true)
  walkEdge(pts, [0, h], [0, -1], [1, 0], h, e.left, true)
  return clean(pts)
}

/** Ajoute les points d'une arête (origine, direction, normale vers l'intérieur) ; le coin d'arrivée est ajouté par l'arête suivante. */
function walkEdge(pts: Pt[], o: Pt, dir: Pt, inward: Pt, len: number, f: Feat[] | undefined, reversed: boolean): void {
  const list = (f ?? []).map((x) => (reversed ? { a: len - x.b, b: len - x.a, depth: x.depth } : x)).sort((p, q) => p.a - q.a)
  const P = (s: number, off: number): Pt => [o[0] + dir[0] * s + inward[0] * off, o[1] + dir[1] * s + inward[1] * off]
  pts.push(P(0, 0))
  for (const x of list) pts.push(P(x.a, 0), P(x.a, x.depth), P(x.b, x.depth), P(x.b, 0))
}

/**
 * Face arrière à charnière : paroi (hauteur `hb`, doigts sur le bas et les côtés), puis une bande étroite (`neckL`..`neckR`)
 * qui se plie, puis le couvercle sur toute la largeur. La bande est plus étroite que l'intérieur pour passer entre les parois
 * latérales quand elle se courbe.
 */
function hingeOutline(w: number, hb: number, zone: number, lidLen: number, bottom: Feat[], vert: Feat[], neckL: number, neckR: number): Pt[] {
  const total = hb + zone + lidLen
  const pts: Pt[] = []
  walkEdge(pts, [0, 0], [1, 0], [0, 1], w, bottom, false)
  walkEdge(pts, [w, 0], [0, 1], [-1, 0], hb, vert, false)
  pts.push([w, hb], [neckR, hb], [neckR, hb + zone], [w, hb + zone], [w, total], [0, total], [0, hb + zone], [neckL, hb + zone], [neckL, hb])
  walkEdge(pts, [0, hb], [0, -1], [1, 0], hb, vert, true)
  return clean(pts)
}

/** Décale vers l'extérieur de `d` (mm) un polygone à angles droits, sens trigonométrique, sans points alignés. */
export function offsetOrtho(poly: Pt[], d: number): Pt[] {
  if (d === 0) return poly.map((p) => [p[0], p[1]] as Pt)
  const n = poly.length
  const dirOf = (a: Pt, b: Pt): Pt => { const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l] }
  return poly.map((cur, i) => {
    const prev = poly[(i + n - 1) % n], next = poly[(i + 1) % n]
    const e1 = dirOf(prev, cur), e2 = dirOf(cur, next)
    // normale extérieure d'une arête (dx, dy) pour un polygone trigonométrique : (dy, -dx)
    return [cur[0] + (e1[1] + e2[1]) * d, cur[1] + (-e1[0] - e2[0]) * d] as Pt
  })
}

const bboxOf = (pts: Pt[]): { x: number; y: number; w: number; h: number } => {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity
  for (const [x, y] of pts) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y) }
  return { x: a, y: b, w: c - a, h: d - b }
}

/** Aire d'un polygone (signée : positive en sens trigonométrique). */
export function polygonArea(p: Pt[]): number {
  let s = 0
  for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1] }
  return s / 2
}

/** Calcule toutes les pièces d'une boîte. Aucune pièce n'est produite si `errors` n'est pas vide. */
export function buildBox(input: Partial<BoxParams>): BoxResult {
  const p = normalizeBox(input)
  const t = p.thickness
  const warnings: string[] = []
  const errors: string[] = []
  const hasBaseOnly = p.lid === 'none'
  // Dimensions extérieures : le fond (et le couvercle fermé) ajoutent chacun une épaisseur en hauteur.
  const extraH = p.lid === 'none' ? t : 2 * t
  const W = p.dimMode === 'inside' ? p.width + 2 * t : p.width
  const D = p.dimMode === 'inside' ? p.depth + 2 * t : p.depth
  const H = p.dimMode === 'inside' ? p.height + extraH : p.height
  const outside = { w: W, d: D, h: H }
  const inside = { w: W - 2 * t, d: D - 2 * t, h: H - extraH }
  const Hw = p.lid === 'closed' || p.lid === 'none' ? H : H - t
  const empty = (): BoxResult => ({ outside, inside, wallHeight: Hw, panels: [], warnings, errors })

  const minInner = Math.max(2 * p.fingerWidth, 4 * t)
  if (inside.w < minInner || inside.d < minInner) errors.push(`Boîte trop petite : le volume utile doit faire au moins ${Math.ceil(minInner)} mm en largeur et en profondeur avec ces doigts et cette épaisseur.`)
  if (inside.h < Math.max(p.fingerWidth, 2 * t)) errors.push(`Boîte trop basse : la hauteur utile doit faire au moins ${Math.ceil(Math.max(p.fingerWidth, 2 * t))} mm.`)
  if (p.fingerWidth < 4 * p.kerf) errors.push('Doigts trop fins par rapport au trait de laser : augmentez la largeur des doigts.')
  if (errors.length) return empty()

  const nW = segmentCount(W - 2 * t, p.fingerWidth)   // languettes du fond sur les arêtes avant/arrière
  const nD = segmentCount(D - 2 * t, p.fingerWidth)   // sur les arêtes latérales
  const nV = (h: number): number => segmentCount(h, p.fingerWidth)

  // Hinge : la paroi arrière est raccourcie, la zone fendue la prolonge en s'incurvant sur un quart de tour.
  let Hb = Hw
  let hingeR = 0
  let lidLen = D
  if (p.lid === 'hinge') {
    hingeR = (2 * p.hingeZone) / Math.PI
    Hb = H - t / 2 - hingeR
    lidLen = D - t / 2 - hingeR
    if (Hb < 2 * t + p.fingerWidth) errors.push(`Boîte trop basse pour cette charnière : la zone souple de ${p.hingeZone} mm demande au moins ${Math.ceil(2 * t + p.fingerWidth + t / 2 + hingeR)} mm de hauteur extérieure. Raccourcissez la zone souple.`)
    if (lidLen < 2 * t) errors.push('Boîte trop peu profonde pour cette charnière.')
    if (errors.length) return empty()
  }

  /** Languettes du fond / du couvercle : sur chaque arête, segments pairs. */
  const tabsX = feats(parityIntervals(W - 2 * t, nW, 0), -t)
  const tabsY = feats(parityIntervals(D - 2 * t, nD, 0), -t)
  /** Encoches correspondantes sur le bord bas/haut d'une paroi (décalées de t : coins réservés aux arêtes verticales). */
  const notchX = feats(parityIntervals(W - 2 * t, nW, 0, t), t)
  const notchY = feats(parityIntervals(D - 2 * t, nD, 0, t), t)

  const vertWall = (hv: number, owns: boolean): Feat[] => feats(parityIntervals(hv, nV(hv), owns ? 1 : 0), t)
  // avant/arrière possèdent les segments pairs (encoches sur les impairs) ; les côtés l'inverse
  const topNotchesX = p.lid === 'closed' ? notchX : undefined
  const topNotchesY = p.lid === 'closed' ? notchY : undefined

  const panels: BoxPanel[] = []
  const add = (id: string, role: PanelRole, name: string, outline: Pt[], slits: Array<[Pt, Pt]> = []): void => {
    const cut = offsetOrtho(outline, p.kerf / 2)
    panels.push({ id, role, name, outline, cut, slits, bbox: bboxOf(cut) })
  }

  // Face avant
  add('front', 'front', 'Face avant', rectOutline(W, Hw, { bottom: notchX, top: topNotchesX, left: vertWall(Hw, false), right: vertWall(Hw, false) }))

  // Face arrière (avec charnière : paroi + zone souple + couvercle d'un seul tenant)
  if (p.lid === 'hinge') {
    // La bande souple passe entre les parois latérales : elle est plus étroite que l'intérieur (jeu de 0,5 mm de chaque côté).
    const neckL = t + 0.5, neckR = W - t - 0.5
    const outline = hingeOutline(W, Hb, p.hingeZone, lidLen, notchX, vertWall(Hb, false), neckL, neckR)
    // fentes : rangées parallèles à l'axe de pliage, décalées d'une demi-période d'une rangée à l'autre
    const slits: Array<[Pt, Pt]> = []
    const y0 = Hb + p.slitPitch, y1 = Hb + p.hingeZone - p.slitPitch
    const sx0 = neckL + 2, sx1 = neckR - 2
    const period = p.slitLength + p.slitGap
    let row = 0
    for (let y = y0; y <= y1 + 1e-9; y += p.slitPitch, row++) {
      const shift = row % 2 === 0 ? 0 : period / 2
      for (let x = sx0 - shift; x < sx1; x += period) {
        const a = Math.max(sx0, x), b = Math.min(sx1, x + p.slitLength)
        if (b - a > 0.5) slits.push([[a, y], [b, y]])
      }
    }
    add('backHinge', 'backHinge', 'Face arrière + charnière + couvercle', outline, slits)
  } else {
    add('back', 'back', 'Face arrière', rectOutline(W, Hw, { bottom: notchX, top: topNotchesX, left: vertWall(Hw, false), right: vertWall(Hw, false) }))
  }

  // Côtés : segments impairs côté avant (arête gauche), côté arrière limité à Hb avec une charnière
  const sideFeatsFront = vertWall(Hw, true)
  const sideFeatsBack = p.lid === 'hinge' ? vertWall(Hb, true) : vertWall(Hw, true)
  add('left', 'left', 'Côté gauche', rectOutline(D, Hw, { bottom: notchY, top: topNotchesY, left: sideFeatsFront, right: sideFeatsBack }))
  add('right', 'right', 'Côté droit', rectOutline(D, Hw, { bottom: notchY, top: topNotchesY, left: sideFeatsFront, right: sideFeatsBack }))

  // Fond
  add('base', 'base', 'Fond', rectOutline(W - 2 * t, D - 2 * t, { bottom: tabsX, top: tabsX, left: tabsY, right: tabsY }))

  if (p.lid === 'closed') add('lid', 'lid', 'Couvercle', rectOutline(W - 2 * t, D - 2 * t, { bottom: tabsX, top: tabsX, left: tabsY, right: tabsY }))
  if (p.lid === 'lip') {
    add('lid', 'lid', 'Couvercle', rectOutline(W, D, {}))
    const c = p.lipClearance
    add('lip', 'lip', 'Rebord du couvercle', rectOutline(W - 2 * t - 2 * c, D - 2 * t - 2 * c, {}))
  }

  // Avertissements de fabrication
  const minSeg = Math.min((W - 2 * t) / nW, (D - 2 * t) / nD, Hw / nV(Hw))
  if (minSeg < 1.5 * t) warnings.push(`Doigts très courts (${minSeg.toFixed(1)} mm pour ${t} mm d'épaisseur) : l'assemblage sera fragile. Augmentez la largeur des doigts ou la taille de la boîte.`)
  if (nV(Hw) < 3) warnings.push('Les arêtes verticales n’ont qu’un ou deux doigts : l’assemblage tiendra surtout par la colle. Réduisez la largeur des doigts.')
  if (nW < 3 || nD < 3) warnings.push('Le fond n’a que très peu de languettes : réduisez la largeur des doigts pour un meilleur maintien.')
  if (p.lid === 'hinge') warnings.push('Charnière souple : le pliage dépend du matériau (épaisseur, sens du fil). Les valeurs par défaut sont un point de départ, à valider sur une chute avant la pièce entière. Une plaque de bois qui ne plie pas se casse.')
  if (p.kerf === 0) warnings.push('Trait de laser à 0 : les assemblages seront lâches (le laser retire de la matière le long du trait). Mesurez-le sur une chute.')
  if (hasBaseOnly) warnings.push('Boîte ouverte : pensez à ajouter une fermeture si besoin.')
  return { outside, inside, wallHeight: Hw, panels, warnings, errors }
}

/** Chemin SVG (unités = mm, origine en haut à gauche de la boîte englobante) d'un contour. */
export function polygonToPath(poly: Pt[], bbox: { x: number; y: number; w: number; h: number }): string {
  const f = (v: number): string => String(Math.round(v * 1000) / 1000)
  const pt = (q: Pt): string => `${f(q[0] - bbox.x)} ${f(bbox.y + bbox.h - q[1])}`
  return 'M' + poly.map(pt).join(' L') + ' Z'
}

/** Contenu SVG (mm) d'une pièce : contour fermé, et fentes de charnière en traits ouverts. */
export function panelMarkup(panel: BoxPanel): string {
  const f = (v: number): string => String(Math.round(v * 1000) / 1000)
  const b = panel.bbox
  const out = [`<path d="${polygonToPath(panel.cut, b)}" fill="none" stroke="#000" stroke-width="0.1"/>`]
  if (panel.slits.length) {
    const d = panel.slits.map(([s, e]) => `M${f(s[0] - b.x)} ${f(b.y + b.h - s[1])} L${f(e[0] - b.x)} ${f(b.y + b.h - e[1])}`).join(' ')
    out.push(`<path d="${d}" fill="none" stroke="#000" stroke-width="0.1"/>`)
  }
  return out.join('')
}
