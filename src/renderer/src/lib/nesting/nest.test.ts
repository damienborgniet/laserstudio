// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { extractOutline, flattenPath, parseTransform, type Pt } from './outline'
import { nest, outerArea, type NestPiece, type Placement } from './nest'

const rect = (id: string, w: number, h: number, rotation = 0): NestPiece => {
  const rings: Pt[][] = [[[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]]
  return { id, w, h, rotation, rings, open: [], area: w * h }
}
const disc = (id: string, r: number): NestPiece => {
  const rings: Pt[][] = [Array.from({ length: 96 }, (_, k) => [r * Math.cos((2 * Math.PI * k) / 96), r * Math.sin((2 * Math.PI * k) / 96)] as Pt)]
  return { id, w: 2 * r, h: 2 * r, rotation: 0, rings, open: [], area: outerArea(rings) }
}
/** Une forme en L, non convexe. */
const ell = (id: string, s: number): NestPiece => {
  const rings: Pt[][] = [[[-s, -s], [0, -s], [0, 0], [s, 0], [s, s], [-s, s]]]
  return { id, w: 2 * s, h: 2 * s, rotation: 0, rings, open: [], area: outerArea(rings) }
}

const world = (pc: NestPiece, pl: Placement): Pt[] => {
  const a = (pl.rotation * Math.PI) / 180
  return pc.rings[0].map(([x, y]) => [x * Math.cos(a) - y * Math.sin(a) + pl.cx, x * Math.sin(a) + y * Math.cos(a) + pl.cy] as Pt)
}
function segDist(a: Pt, b: Pt, c: Pt, d: Pt): number {
  const pd = (p: Pt, s: Pt, e: Pt): number => {
    const dx = e[0] - s[0], dy = e[1] - s[1], l = dx * dx + dy * dy
    const t = l ? Math.max(0, Math.min(1, ((p[0] - s[0]) * dx + (p[1] - s[1]) * dy) / l)) : 0
    return Math.hypot(p[0] - (s[0] + t * dx), p[1] - (s[1] + t * dy))
  }
  const cross = (o: Pt, p: Pt, q: Pt): number => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0])
  if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return 0
  return Math.min(pd(a, c, d), pd(b, c, d), pd(c, a, b), pd(d, a, b))
}
const minDist = (p: Pt[], q: Pt[]): number => {
  let m = Infinity
  for (let i = 0; i < p.length; i++) for (let j = 0; j < q.length; j++) m = Math.min(m, segDist(p[i], p[(i + 1) % p.length], q[j], q[(j + 1) % q.length]))
  return m
}
const inside = (pt: Pt, r: Pt[]): boolean => {
  let ins = false
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > pt[1] !== r[j][1] > pt[1] && pt[0] < ((r[j][0] - r[i][0]) * (pt[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) ins = !ins
  return ins
}

/** Vérifie toutes les garanties sur un résultat. */
function check(pieces: NestPiece[], res: Awaited<ReturnType<typeof nest>>, W: number, H: number, spacing: number): void {
  const byId = new Map(pieces.map((p) => [p.id, p]))
  const polys = res.placements.map((pl) => ({ id: pl.id, pts: world(byId.get(pl.id)!, pl), pl }))
  for (const { pts, pl, id } of polys) {
    for (const [x, y] of pts) {
      expect(x).toBeGreaterThanOrEqual(-1e-6); expect(y).toBeGreaterThanOrEqual(-1e-6)
      expect(x).toBeLessThanOrEqual(W + 1e-6); expect(y).toBeLessThanOrEqual(H + 1e-6)
    }
    // la boîte tournée de l'élément reste dans la zone
    const pc = byId.get(id)!, a = (pl.rotation * Math.PI) / 180
    const aw = pc.w * Math.abs(Math.cos(a)) + pc.h * Math.abs(Math.sin(a)), ah = pc.w * Math.abs(Math.sin(a)) + pc.h * Math.abs(Math.cos(a))
    expect(pl.cx - aw / 2).toBeGreaterThanOrEqual(-1e-6); expect(pl.cx + aw / 2).toBeLessThanOrEqual(W + 1e-6)
    expect(pl.cy - ah / 2).toBeGreaterThanOrEqual(-1e-6); expect(pl.cy + ah / 2).toBeLessThanOrEqual(H + 1e-6)
  }
  for (let i = 0; i < polys.length; i++) for (let j = i + 1; j < polys.length; j++) {
    const d = minDist(polys[i].pts, polys[j].pts)
    expect(d, `${polys[i].id}/${polys[j].id}`).toBeGreaterThanOrEqual(spacing - 1e-6)
    expect(inside(polys[i].pts[0], polys[j].pts) || inside(polys[j].pts[0], polys[i].pts)).toBe(false)
  }
}

describe('contours SVG', () => {
  it('rect, cercle, transformations', () => {
    const o = extractOutline('<rect x="1" y="2" width="10" height="5" transform="translate(10 0)"/><circle cx="0" cy="0" r="5"/>', 0.01)
    expect(o.rings).toHaveLength(2)
    expect(outerArea([o.rings[0]])).toBeCloseTo(50, 5)
    expect(outerArea([o.rings[1]])).toBeCloseTo(Math.PI * 25, 0)
    expect(Math.min(...o.rings[0].map((p) => p[0]))).toBeCloseTo(11, 6)
  })
  it('chemins : relatifs, courbes, arcs, drapeaux compacts', () => {
    const sq = flattenPath('M0 0 h10 v10 h-10 z', 0.05)
    expect(sq).toHaveLength(1)
    expect(sq[0].closed).toBe(true)
    const circle = flattenPath('M 0 5 a5 5 0 1 0 10 0 a5 5 0 1 0 -10 0 z', 0.01)
    expect(outerArea([circle[0].pts])).toBeCloseTo(Math.PI * 25, 0)
    const compact = flattenPath('M0 0a5 5 0 00 10 0', 0.05)
    expect(compact[0].pts.at(-1)).toEqual([10, 0])
    const cubic = flattenPath('M0 0C0 10 10 10 10 0', 0.01)
    expect(Math.max(...cubic[0].pts.map((p) => p[1]))).toBeCloseTo(7.5, 1)
  })
  it('transformations imbriquées et rotate', () => {
    const m = parseTransform('translate(5 5) rotate(90)')
    expect(m[4]).toBe(5)
    const o = extractOutline('<g transform="rotate(90)"><rect width="10" height="2"/></g>', 0.05)
    const xs = o.rings[0].map((p) => p[0])
    expect(Math.min(...xs)).toBeCloseTo(-2, 6)
    expect(Math.max(...xs)).toBeCloseTo(0, 6)
  })
  it('ignore ce qui est caché ou non géré', () => {
    const o = extractOutline('<defs><rect width="9" height="9"/></defs><use href="#a"/><rect width="2" height="2" display="none"/>', 0.05)
    expect(o.rings).toHaveLength(0)
    expect(o.skipped).toBe(true)
  })
})

describe('imbrication', () => {
  it('pose des rectangles sans chevauchement, avec l’espacement demandé', async () => {
    const pieces = Array.from({ length: 12 }, (_, i) => rect('r' + i, 40 + (i % 3) * 10, 25 + (i % 4) * 5))
    const res = await nest(pieces, { width: 300, height: 200, spacing: 5, strategy: 'material' })
    expect(res.unplaced).toEqual([])
    check(pieces, res, 300, 200, 5)
  })

  it('remplit une plaque au plus juste (4 × 100×50 dans 210×110, espacement 5)', async () => {
    const pieces = ['a', 'b', 'c', 'd'].map((id) => rect(id, 100, 50))
    const res = await nest(pieces, { width: 210, height: 110, spacing: 5, strategy: 'material' })
    expect(res.placements).toHaveLength(4)
    check(pieces, res, 210, 110, 5)
  })

  it('tourne une pièce quand il le faut, et pas en mode « conserver les orientations »', async () => {
    const bar = [rect('bar', 180, 30)]
    const material = await nest(bar, { width: 40, height: 200, spacing: 2, strategy: 'material' })
    expect(material.placements).toHaveLength(1)
    expect(material.placements[0].rotation % 180).toBeCloseTo(90, 5)
    check(bar, material, 40, 200, 2)
    const keep = await nest(bar, { width: 40, height: 200, spacing: 2, strategy: 'keep' })
    expect(keep.unplaced).toEqual(['bar'])
  })

  it('en mode « conserver », la rotation de départ est respectée', async () => {
    const pieces = [rect('a', 60, 20, 30), rect('b', 60, 20, 0)]
    const res = await nest(pieces, { width: 200, height: 200, spacing: 3, strategy: 'keep' })
    const rot = Object.fromEntries(res.placements.map((p) => [p.id, p.rotation]))
    expect(rot.a).toBeCloseTo(30, 6)
    expect(rot.b).toBeCloseTo(0, 6)
    check(pieces, res, 200, 200, 3)
  })

  it('signale les pièces impossibles à poser', async () => {
    const pieces = [rect('ok', 50, 50), rect('trop-grand', 400, 400)]
    const res = await nest(pieces, { width: 200, height: 200, spacing: 5, strategy: 'material' })
    expect(res.unplaced).toEqual(['trop-grand'])
    expect(res.placements.map((p) => p.id)).toEqual(['ok'])
  })

  it('imbrique des formes non convexes et des disques', async () => {
    const pieces = [ell('L1', 30), ell('L2', 30), ell('L3', 30), disc('d1', 18), disc('d2', 18), disc('d3', 12)]
    const res = await nest(pieces, { width: 200, height: 150, spacing: 4, strategy: 'material' })
    expect(res.unplaced).toEqual([])
    check(pieces, res, 200, 150, 4)
  })

  it('espacement nul : aucune superposition', async () => {
    const pieces = Array.from({ length: 6 }, (_, i) => rect('s' + i, 50, 30))
    const res = await nest(pieces, { width: 160, height: 100, spacing: 0, strategy: 'material' })
    check(pieces, res, 160, 100, 0)
  })

  it('la stratégie « matière » est au moins aussi compacte que « conserver » sur un cas qui demande de tourner', async () => {
    const pieces = [rect('h1', 120, 20), rect('h2', 120, 20), rect('v1', 20, 90), rect('v2', 20, 90), rect('v3', 20, 90)]
    const area = { width: 130, height: 130, spacing: 3 }
    const m = await nest(pieces, { ...area, strategy: 'material' })
    const k = await nest(pieces, { ...area, strategy: 'keep' })
    expect(m.placements.length).toBeGreaterThanOrEqual(k.placements.length)
    check(pieces, m, 130, 130, 3)
  })

  it('« temps » renvoie un trajet estimé et tout est posé', async () => {
    const pieces = Array.from({ length: 8 }, (_, i) => rect('t' + i, 40, 30))
    const res = await nest(pieces, { width: 250, height: 150, spacing: 5, strategy: 'time' })
    expect(res.unplaced).toEqual([])
    expect(res.travel).toBeGreaterThan(0)
    check(pieces, res, 250, 150, 5)
  })

  it('reste rapide sur une plaque courante avec beaucoup de pièces', async () => {
    const pieces = Array.from({ length: 40 }, (_, i) => rect('q' + i, 20 + (i % 5) * 6, 15 + (i % 7) * 4))
    const t = performance.now()
    const res = await nest(pieces, { width: 400, height: 300, spacing: 3, strategy: 'material', budgetMs: 4000 })
    expect(performance.now() - t).toBeLessThan(15000)
    check(pieces, res, 400, 300, 3)
  })
})
