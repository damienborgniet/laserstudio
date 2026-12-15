import { describe, expect, it } from 'vitest'
import {
  buildBox,
  DEFAULT_BOX,
  normalizeBox,
  offsetOrtho,
  panelMarkup,
  polygonArea,
  rectOutline,
  segmentCount,
  type BoxParams,
  type BoxPanel,
  type BoxResult,
  type Pt
} from './boxes'

const box = (o: Partial<BoxParams> = {}): BoxResult => buildBox({ ...DEFAULT_BOX, ...o })

function inPoly(poly: Pt[], x: number, y: number): boolean {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c
  }
  return c
}

const perimeter = (p: Pt[]): number => p.reduce((s, a, i) => s + Math.hypot(a[0] - p[(i + 1) % p.length][0], a[1] - p[(i + 1) % p.length][1]), 0)

/** Place chaque pièce dans la boîte assemblée et compte, pour chaque point d'une grille, combien de pièces le contiennent. */
function assemble(p: BoxParams, zMax = Infinity): { overlaps: number; holes: number; strays: number; samples: number } {
  const r = buildBox(p)
  expect(r.errors).toEqual([])
  const { w: W, d: D, h: H } = r.outside
  const t = p.thickness, c = p.lipClearance
  type Placed = { slab: (x: number, y: number, z: number) => boolean; uv: (x: number, y: number, z: number) => Pt; poly: Pt[] }
  const placed: Placed[] = r.panels.map((pn): Placed => {
    const poly = pn.outline
    switch (pn.role) {
      case 'front': return { poly, slab: (_x, y) => y < t, uv: (x, _y, z) => [x, z] }
      case 'back':
      case 'backHinge': return { poly, slab: (_x, y) => y > D - t, uv: (x, _y, z) => [x, z] }
      case 'left': return { poly, slab: (x) => x < t, uv: (_x, y, z) => [y, z] }
      case 'right': return { poly, slab: (x) => x > W - t, uv: (_x, y, z) => [y, z] }
      case 'base': return { poly, slab: (_x, _y, z) => z < t, uv: (x, y) => [x - t, y - t] }
      case 'lid':
        return p.lid === 'closed'
          ? { poly, slab: (_x, _y, z) => z > H - t, uv: (x, y) => [x - t, y - t] }
          : { poly, slab: (_x, _y, z) => z > H - t, uv: (x, y) => [x, y] }
      case 'lip': return { poly, slab: (_x, _y, z) => z > H - 2 * t && z < H - t, uv: (x, y) => [x - t - c, y - t - c] }
    }
  })
  const lipVol = (x: number, y: number, z: number): boolean => p.lid === 'lip' && z > H - 2 * t && z < H - t && x > t + c && x < W - t - c && y > t + c && y < D - t - c
  const cavityTop = p.lid === 'none' ? Infinity : H - t
  let overlaps = 0, holes = 0, strays = 0, samples = 0
  const step = 0.6
  for (let x = 0.0713; x < W; x += step) {
    for (let y = 0.0371; y < D; y += step) {
      for (let z = 0.0529; z < H && z <= zMax; z += step) {
        const shell = !(x > t && x < W - t && y > t && y < D - t && z > t && z < cavityTop)
        let n = 0
        for (const pl of placed) if (pl.slab(x, y, z)) { const [u, v] = pl.uv(x, y, z); if (inPoly(pl.poly, u, v)) n++ }
        const want = shell || lipVol(x, y, z) ? 1 : 0
        samples++
        if (n > want) overlaps++
        else if (n < want) holes++
        else if (n > 1) strays++
      }
    }
  }
  return { overlaps, holes, strays, samples }
}

describe('segmentCount', () => {
  it('donne toujours un nombre impair de segments, de largeur proche de celle demandée', () => {
    for (let len = 6; len < 400; len += 3.7) {
      for (const fw of [4, 6, 8, 10, 15]) {
        const n = segmentCount(len, fw)
        expect(n % 2).toBe(1)
        expect(n).toBeGreaterThanOrEqual(1)
        if (len >= fw) {
          const ratio = len / n / fw
          expect(ratio).toBeGreaterThan(0.6)
          expect(ratio).toBeLessThan(2.1)
        }
      }
    }
  })
})

describe('offsetOrtho', () => {
  it('élargit un rectangle de kerf/2 de chaque côté', () => {
    const r = offsetOrtho([[0, 0], [10, 0], [10, 5], [0, 5]], 0.5)
    expect(polygonArea(r)).toBeCloseTo(66, 9)
    expect(r[0]).toEqual([-0.5, -0.5])
  })

  it('suit la formule aire + périmètre·d + 4d² sur une forme concave', () => {
    const L: Pt[] = [[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]]
    const d = 0.5
    expect(polygonArea(offsetOrtho(L, d))).toBeCloseTo(polygonArea(L) + perimeter(L) * d + 4 * d * d, 9)
  })

  it('ne change rien avec un décalage nul', () => {
    const L: Pt[] = [[0, 0], [4, 0], [4, 4], [0, 4]]
    expect(offsetOrtho(L, 0)).toEqual(L)
  })
})

describe('rectOutline', () => {
  it('sans doigts, donne un rectangle de quatre coins', () => {
    const r = rectOutline(30, 20, {})
    expect(r).toHaveLength(4)
    expect(polygonArea(r)).toBeCloseTo(600, 9)
  })

  it('une languette ajoute de la surface, une encoche en retire', () => {
    const tab = rectOutline(30, 20, { bottom: [{ a: 5, b: 10, depth: -3 }] })
    const notch = rectOutline(30, 20, { bottom: [{ a: 5, b: 10, depth: 3 }] })
    expect(polygonArea(tab)).toBeCloseTo(600 + 15, 9)
    expect(polygonArea(notch)).toBeCloseTo(600 - 15, 9)
  })

  it('une encoche dans un coin ne laisse aucun point parasite', () => {
    const r = rectOutline(30, 20, { left: [{ a: 0, b: 6, depth: 3 }], bottom: [{ a: 3, b: 9, depth: 3 }] })
    expect(polygonArea(r)).toBeCloseTo(600 - 18 - 18, 9)
    expect(r.some((q) => q[0] === 0 && q[1] === 0)).toBe(false)
  })
})

describe('buildBox : pièces et dimensions', () => {
  it('produit les pièces attendues selon le couvercle', () => {
    const roles = (lid: BoxParams['lid']): string[] => box({ lid }).panels.map((x) => x.role).sort()
    expect(roles('none')).toEqual(['back', 'base', 'front', 'left', 'right'])
    expect(roles('closed')).toEqual(['back', 'base', 'front', 'left', 'lid', 'right'])
    expect(roles('lip')).toEqual(['back', 'base', 'front', 'left', 'lid', 'lip', 'right'])
    expect(roles('hinge')).toEqual(['backHinge', 'base', 'front', 'left', 'right'])
  })

  it('convertit les dimensions intérieures en extérieures', () => {
    const r = box({ dimMode: 'inside', width: 100, depth: 70, height: 50, thickness: 3, lid: 'closed' })
    expect(r.outside).toEqual({ w: 106, d: 76, h: 56 })
    expect(r.inside).toEqual({ w: 100, d: 70, h: 50 })
    const o = box({ dimMode: 'inside', lid: 'none', height: 50 })
    expect(o.outside.h).toBe(53)
  })

  it('accepte des dimensions extérieures', () => {
    const r = box({ dimMode: 'outside', width: 120, depth: 80, height: 60, thickness: 4, lid: 'closed' })
    expect(r.outside).toEqual({ w: 120, d: 80, h: 60 })
    expect(r.inside).toEqual({ w: 112, d: 72, h: 52 })
  })

  it('tous les contours sont à angles droits, orientés dans le sens trigonométrique et de surface positive', () => {
    for (const lid of ['none', 'closed', 'lip', 'hinge'] as const) {
      for (const pn of box({ lid, kerf: 0.15 }).panels) {
        for (const poly of [pn.outline, pn.cut]) {
          expect(polygonArea(poly)).toBeGreaterThan(0)
          poly.forEach((a, i) => {
            const b = poly[(i + 1) % poly.length]
            expect(Math.abs(a[0] - b[0]) < 1e-9 || Math.abs(a[1] - b[1]) < 1e-9).toBe(true)
          })
        }
      }
    }
  })

  it('refuse une boîte trop petite et ne produit alors aucune pièce', () => {
    const r = box({ width: 10, depth: 10, height: 5 })
    expect(r.errors.length).toBeGreaterThan(0)
    expect(r.panels).toEqual([])
  })

  it('refuse des doigts plus fins que le trait de laser', () => {
    const r = box({ fingerWidth: 1, kerf: 0.5 })
    expect(r.errors.join(' ')).toMatch(/trait de laser/)
  })

  it('avertit quand le trait de laser est nul et pour une charnière', () => {
    expect(box({ kerf: 0 }).warnings.join(' ')).toMatch(/lâches/)
    expect(box({ lid: 'hinge' }).warnings.join(' ')).toMatch(/chute/)
  })

  it('normalise les valeurs absurdes', () => {
    const n = normalizeBox({ width: NaN, thickness: 1000, kerf: -3, lid: 'x' as never, dimMode: 'y' as never })
    expect(n.width).toBe(DEFAULT_BOX.width)
    expect(n.thickness).toBe(20)
    expect(n.kerf).toBe(0)
    expect(n.lid).toBe(DEFAULT_BOX.lid)
    expect(n.dimMode).toBe('inside')
  })
})

describe('buildBox : compensation du trait de laser', () => {
  it('élargit chaque contour de kerf et suit la formule des aires', () => {
    const a = box({ kerf: 0 }), b = box({ kerf: 0.2 })
    expect(a.panels.length).toBe(b.panels.length)
    b.panels.forEach((pn, i) => {
      const nominal = a.panels[i]
      expect(pn.bbox.w).toBeCloseTo(nominal.bbox.w + 0.2, 9)
      expect(pn.bbox.h).toBeCloseTo(nominal.bbox.h + 0.2, 9)
      expect(polygonArea(pn.cut)).toBeCloseTo(polygonArea(pn.outline) + perimeter(pn.outline) * 0.1 + 4 * 0.01, 6)
    })
  })

  it('les languettes grossissent et les encoches rétrécissent (assemblage serré)', () => {
    const r = box({ kerf: 0.2, lid: 'none' })
    const base = r.panels.find((x) => x.role === 'base')!
    const front = r.panels.find((x) => x.role === 'front')!
    const t = DEFAULT_BOX.thickness
    // Le décalage conserve l'ordre des sommets : le sommet i du contour compensé correspond au sommet i du contour nominal.
    const floors = (pn: BoxPanel, y: number): number[] => {
      const out: number[] = []
      pn.outline.forEach((q, i) => {
        const n = pn.outline[(i + 1) % pn.outline.length]
        if (Math.abs(q[1] - y) < 1e-9 && Math.abs(n[1] - y) < 1e-9 && Math.abs(n[0] - q[0]) > 1e-9) out.push(i)
      })
      return out
    }
    const width = (poly: Pt[], i: number): number => Math.abs(poly[(i + 1) % poly.length][0] - poly[i][0])
    const tabs = floors(base, -t)
    // Les encoches aux deux extrémités rejoignent celles des arêtes verticales (un seul vide en L) : seules les intérieures sont des encoches simples.
    const W = r.outside.w
    const notches = floors(front, t).filter((i) => Math.min(front.outline[i][0], front.outline[(i + 1) % front.outline.length][0]) > t + 1e-9 && Math.max(front.outline[i][0], front.outline[(i + 1) % front.outline.length][0]) < W - t - 1e-9)
    expect(tabs.length).toBeGreaterThan(3)
    expect(notches.length).toBeGreaterThan(3)
    for (const i of tabs) expect(width(base.cut, i)).toBeCloseTo(width(base.outline, i) + 0.2, 9)
    for (const i of notches) expect(width(front.cut, i)).toBeCloseTo(width(front.outline, i) - 0.2, 9)
  })
})

describe('buildBox : assemblage en 3D (aucun chevauchement, coque complète)', () => {
  const cases: Array<[string, Partial<BoxParams>]> = [
    ['sans couvercle', { lid: 'none' }],
    ['couvercle fermé', { lid: 'closed' }],
    ['couvercle à rebord', { lid: 'lip' }],
    ['dimensions extérieures, doigts larges', { dimMode: 'outside', width: 120, depth: 90, height: 60, thickness: 4, fingerWidth: 10, lid: 'closed' }],
    ['boîte plate et épaisseur fine', { width: 80, depth: 60, height: 20, thickness: 2, fingerWidth: 5, lid: 'lip' }]
  ]
  for (const [name, o] of cases) {
    it(name, () => {
      const r = assemble({ ...DEFAULT_BOX, ...o } as BoxParams)
      expect(r.samples).toBeGreaterThan(200000)
      expect(r.overlaps).toBe(0)
      expect(r.holes).toBe(0)
    })
  }

  it('charnière : parois et fond sans chevauchement jusqu’au haut de la paroi arrière', () => {
    const p = { ...DEFAULT_BOX, lid: 'hinge' as const }
    const r = buildBox(p)
    const R = (2 * p.hingeZone) / Math.PI
    const hb = r.outside.h - p.thickness / 2 - R
    const out = assemble(p, hb - 0.01)
    expect(out.overlaps).toBe(0)
    expect(out.holes).toBe(0)
  })
})

describe('buildBox : charnière souple', () => {
  const p: BoxParams = { ...DEFAULT_BOX, lid: 'hinge' }
  const r = buildBox(p)
  const hp = r.panels.find((x) => x.role === 'backHinge') as BoxPanel
  const R = (2 * p.hingeZone) / Math.PI
  const t = p.thickness
  const hb = r.outside.h - t / 2 - R

  it('la longueur dépliée correspond à la boîte repliée (quart de cercle de longueur égale à la zone)', () => {
    const lidLen = r.outside.d - t / 2 - R
    const total = hb + p.hingeZone + lidLen
    const bb = (poly: Pt[]): number => Math.max(...poly.map((q) => q[1])) - Math.min(...poly.map((q) => q[1]))
    expect(bb(hp.outline)).toBeCloseTo(total, 9)
    expect(hb + R).toBeCloseTo(r.outside.h - t / 2, 9)
    expect(lidLen + R).toBeCloseTo(r.outside.d - t / 2, 9)
  })

  it('la bande souple est plus étroite que l’intérieur (elle passe entre les parois)', () => {
    const W = r.outside.w
    const mid = hb + p.hingeZone / 2
    expect(hp.outline.some((q) => q[1] > hb + 1e-6 && q[1] < hb + p.hingeZone - 1e-6)).toBe(false)
    expect(inPoly(hp.outline, t - 0.1, mid)).toBe(false)
    expect(inPoly(hp.outline, t + 0.7, mid)).toBe(true)
    expect(inPoly(hp.outline, W - t - 0.7, mid)).toBe(true)
    expect(inPoly(hp.outline, W - t + 0.1, mid)).toBe(false)
    // et le couvercle, au-dessus, reprend toute la largeur
    expect(inPoly(hp.outline, 0.3, hb + p.hingeZone + 5)).toBe(true)
    expect(inPoly(hp.outline, W - 0.3, hb + p.hingeZone + 5)).toBe(true)
  })

  it('les fentes sont dans la zone souple, parallèles à l’axe de pliage, et ne se touchent pas', () => {
    const W = r.outside.w
    expect(hp.slits.length).toBeGreaterThan(10)
    const rows = new Map<string, Array<[number, number]>>()
    for (const [a, b] of hp.slits) {
      expect(a[1]).toBe(b[1])
      expect(a[1]).toBeGreaterThan(hb)
      expect(a[1]).toBeLessThan(hb + p.hingeZone)
      expect(a[0]).toBeGreaterThanOrEqual(t)
      expect(b[0]).toBeLessThanOrEqual(W - t)
      expect(b[0] - a[0]).toBeLessThanOrEqual(p.slitLength + 1e-9)
      const k = a[1].toFixed(6)
      rows.set(k, [...(rows.get(k) ?? []), [a[0], b[0]]])
    }
    for (const list of rows.values()) {
      list.sort((u, v) => u[0] - v[0])
      for (let i = 1; i < list.length; i++) expect(list[i][0] - list[i - 1][1]).toBeGreaterThanOrEqual(p.slitGap - 1e-9)
    }
    expect(rows.size).toBeGreaterThan(3)
  })

  it('refuse une zone souple trop grande pour la hauteur de la boîte', () => {
    const e = box({ lid: 'hinge', height: 15, hingeZone: 60 })
    expect(e.errors.join(' ')).toMatch(/charnière/)
    expect(e.panels).toEqual([])
  })
})

describe('panelMarkup', () => {
  it('produit un chemin fermé dont toutes les coordonnées sont dans la boîte englobante, axe Y vers le bas', () => {
    for (const lid of ['closed', 'hinge'] as const) {
      for (const pn of box({ lid }).panels) {
        const m = panelMarkup(pn)
        expect(m).toMatch(/^<path d="M[^"]+ Z"/)
        // seules les coordonnées des attributs d="…" comptent (le stroke-width n'en fait pas partie) : elles vont par paires
        const d = [...m.matchAll(/d="([^"]+)"/g)].flatMap((x) => [...x[1].matchAll(/-?\d+(?:\.\d+)?/g)].map((y) => parseFloat(y[0])))
        expect(d.length % 2).toBe(0)
        for (let i = 0; i < d.length; i += 2) {
          expect(d[i]).toBeGreaterThanOrEqual(-1e-6)
          expect(d[i]).toBeLessThanOrEqual(pn.bbox.w + 1e-6)
          expect(d[i + 1]).toBeGreaterThanOrEqual(-1e-6)
          expect(d[i + 1]).toBeLessThanOrEqual(pn.bbox.h + 1e-6)
        }
      }
    }
  })

  it('n’emploie que des chemins et aucune balise dangereuse', () => {
    for (const pn of box({ lid: 'hinge' }).panels) expect(panelMarkup(pn)).not.toMatch(/<(script|image|use|foreignObject)|on\w+=/i)
  })
})
