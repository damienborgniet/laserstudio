// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { LaserElement } from '@/store'
import { validateProgram } from '@shared/gcode'
import { emptyProfile } from '@shared/materials'
import { EmulatorTransport } from '../../../../main/dev/GrblEmulator'
import { LaserService } from '../../../../main/services/LaserService'
import { generateGcode, hatch, type GcodeInput } from './generate'

const sheet = { width: 200, height: 100, margin: 5, spacing: 5 }
const el = (p: Partial<LaserElement> & { id: string }): LaserElement => ({
  name: p.id, markup: '<rect x="0" y="0" width="20" height="20"/>', viewBox: { x: 0, y: 0, w: 20, h: 20 },
  x: 10, y: 10, w: 20, h: 20, rotation: 0, operation: 'cut', visible: true, ...p
})
const profile = (over: { cutting?: object; engraving?: object } = {}): GcodeInput['profile'] => {
  const p = emptyProfile()
  return {
    materialName: 'Test', thicknessMm: 3,
    profile: { name: 'p', cutting: { ...p.cutting, power: 80, speed: 600, passes: 1, airAssist: false, ...over.cutting }, engraving: { ...p.engraving, power: 20, speed: 3000, passes: 1, lineInterval: 1, mode: 'fill', ...over.engraving } }
  }
}
const input = (over: Partial<GcodeInput> = {}): GcodeInput => ({
  elements: [el({ id: 'a' })], sheet, profile: profile(), area: { width: 400, height: 415 }, sMax: 1000, rapidSpeed: 6000, ...over
})
const lim = { maxX: 400, maxY: 415, sMax: 1000, feedMax: 6000 }

describe('génération de G-code', () => {
  it('refuse sans profil, ou avec des réglages non renseignés', () => {
    expect(generateGcode(input({ profile: null })).errors[0]).toMatch(/profil/)
    expect(generateGcode(input({ profile: profile({ cutting: { power: 0 } }) })).errors[0]).toMatch(/découpe/)
    expect(generateGcode(input({ elements: [el({ id: 'a', operation: 'engrave' })], profile: profile({ engraving: { speed: 0 } }) })).errors[0]).toMatch(/gravure/)
    expect(generateGcode(input({ elements: [] })).errors[0]).toMatch(/Aucun élément/)
  })

  it('découpe un carré : unités, puissance, vitesse, air assist, fin sûre', () => {
    const r = generateGcode(input({ profile: profile({ cutting: { airAssist: true } }) }))
    expect(r.errors).toEqual([])
    expect(r.lines.slice(0, 3)).toEqual(['G21', 'G90', 'M8'])
    expect(r.lines).toContain('M4 S800')
    expect(r.lines.some((l) => /^G1 .* F600$/.test(l))).toBe(true)
    expect(r.lines[r.lines.length - 1]).toMatch(/^G0 X0 Y0$|^M9$/)
    expect(r.lines.indexOf('M9')).toBeGreaterThan(r.lines.lastIndexOf('M5'))
    expect(r.stats.cutLength).toBeCloseTo(80, 3)
    expect(r.stats.cutShapes).toBe(1)
    expect(r.lines.every((l) => l.length <= 80 && !l.includes('$'))).toBe(true)
    expect(validateProgram(r.lines, lim).errors).toEqual([])
  })

  it('applique le nombre de passes', () => {
    const r = generateGcode(input({ profile: profile({ cutting: { passes: 3 } }) }))
    expect(r.lines.filter((l) => l.startsWith('M4')).length).toBe(3)
    expect(r.lines.filter((l) => l === 'M5').length).toBe(3)
    expect(r.stats.cutLength).toBeCloseTo(240, 3)
    expect(r.segments.filter((s) => s.kind === 'cut' && s.pass === 3).length).toBeGreaterThan(0)
    expect(r.lines.filter((l) => / F600$/.test(l)).length).toBe(3)
  })

  it('coupe les trous avant le contour extérieur', () => {
    const markup = '<path fill-rule="evenodd" d="M0 0H40V40H0Z M15 15H25V25H15Z"/>'
    const r = generateGcode(input({ elements: [el({ id: 'a', markup, viewBox: { x: 0, y: 0, w: 40, h: 40 }, w: 40, h: 40, x: 50, y: 20 })] }))
    expect(r.errors).toEqual([])
    const firstCut = r.segments.find((s) => s.kind === 'cut')!
    // le trou est au centre de la pièce (X 65..75), l'extérieur commence à X 50
    expect(firstCut.x0).toBeGreaterThanOrEqual(65 - 1e-6)
    expect(firstCut.x0).toBeLessThanOrEqual(75 + 1e-6)
    expect(r.stats.cutLength).toBeCloseTo(160 + 40, 3)
  })

  it('coupe un trait ouvert placé à l’intérieur d’un contour (fentes de charnière) avant le contour extérieur', () => {
    const markup = '<path d="M0 0L40 0L40 40L0 40Z"/><path fill="none" d="M10 20L30 20"/>'
    const r = generateGcode(input({ elements: [el({ id: 'a', markup, viewBox: { x: 0, y: 0, w: 40, h: 40 }, w: 40, h: 40, x: 50, y: 20 })] }))
    expect(r.errors).toEqual([])
    const cuts = r.segments.filter((s) => s.kind === 'cut')
    // la fente (30 mm de long à mi-hauteur de la pièce, X 60..80) se coupe d'abord : le premier tracé est à l'intérieur de la pièce
    const first = cuts[0]
    expect(first.x0).toBeGreaterThan(50 + 5)
    expect(first.x0).toBeLessThan(90 - 5)
    expect(r.stats.cutLength).toBeCloseTo(160 + 20, 3)
  })

  it('signale les pièces qui dépassent de la plaque (découpées hors du matériau), pas celles qui sont dedans', () => {
    const inside = generateGcode(input({ elements: [el({ id: 'a', x: 10, y: 10 })] }))
    expect(inside.warnings.join(' ')).not.toMatch(/dépassent de la plaque/)
    const edge = generateGcode(input({ elements: [el({ id: 'b', x: 180, y: 80 })] })) // 180 + 20 = 200 = bord de la plaque : dedans
    expect(edge.warnings.join(' ')).not.toMatch(/dépassent de la plaque/)
    const out = generateGcode(input({ elements: [el({ id: 'c', name: 'Pièce parquée', x: 250, y: 10 }), el({ id: 'd', x: 10, y: 10 })] }))
    expect(out.errors).toEqual([])
    expect(out.warnings.join(' ')).toMatch(/1 pièce\(s\) dépassent de la plaque \(Pièce parquée\)/)
  })

  it('un trait ouvert hors de tout contour reste coupé à son tour, sans passer avant', () => {
    const markup = '<path d="M0 0L10 0L10 10L0 10Z"/><path fill="none" d="M30 0L40 0"/>'
    const r = generateGcode(input({ elements: [el({ id: 'a', markup, viewBox: { x: 0, y: 0, w: 40, h: 10 }, w: 40, h: 10, x: 50, y: 20 })] }))
    expect(r.errors).toEqual([])
    expect(r.stats.cutLength).toBeCloseTo(40 + 10, 3)
  })

  it('grave en remplissage avant de découper, avec l’intervalle demandé', () => {
    const r = generateGcode(input({ elements: [el({ id: 'e', operation: 'engrave' }), el({ id: 'c', x: 100 })] }))
    expect(r.errors).toEqual([])
    const firstEng = r.segments.findIndex((s) => s.kind === 'engrave')
    const firstCut = r.segments.findIndex((s) => s.kind === 'cut')
    expect(firstEng).toBeGreaterThanOrEqual(0)
    expect(firstEng).toBeLessThan(firstCut)
    expect(r.stats.engraveLength).toBeCloseTo(20 * 20, 1) // 20 lignes de 20 mm (intervalle 1 mm)
    expect(r.lines).toContain('M4 S200')
    expect(r.lines.some((l) => / F3000$/.test(l))).toBe(true)
  })

  it('mode ligne : grave seulement le contour', () => {
    const r = generateGcode(input({ elements: [el({ id: 'e', operation: 'engrave' })], profile: profile({ engraving: { mode: 'line' } }) }))
    expect(r.stats.engraveLength).toBeCloseTo(80, 3)
  })

  it('le remplissage respecte les trous', () => {
    const outer: Array<[number, number]> = [[0, 0], [10, 0], [10, 10], [0, 10]]
    const hole: Array<[number, number]> = [[4, 4], [6, 4], [6, 6], [4, 6]]
    const lines = hatch([outer, hole], 1)
    const at5 = lines.filter((l) => Math.abs(l[0][1] - 4.5) < 1e-6)
    expect(at5).toHaveLength(2)
    const total = lines.reduce((n, l) => n + Math.abs(l[1][0] - l[0][0]), 0)
    expect(total).toBeCloseTo(100 - 4, 1)
  })

  it('signale les déplacements hors de la course de la machine', () => {
    const r = generateGcode(input({ area: { width: 15, height: 100 } }))
    expect(r.errors.join(' ')).toMatch(/sortent de la zone/)
  })

  it('tient compte de la rotation et de l’origine avant gauche', () => {
    const r = generateGcode(input({ elements: [el({ id: 'a', x: 0, y: 80 })] }))
    const ys = r.segments.filter((s) => s.kind === 'cut').flatMap((s) => [s.y0, s.y1])
    expect(Math.min(...ys)).toBeCloseTo(0, 3) // pièce posée contre le bas de la plaque (y = 80..100 à l'écran)
    expect(Math.max(...ys)).toBeCloseTo(20, 3)
  })

  it('le programme généré passe le contrôle et s’exécute sur l’émulateur', async () => {
    const r = generateGcode(input({ elements: [el({ id: 'e', operation: 'engrave', w: 10, h: 10, x: 5, y: 80 }), el({ id: 'c', x: 40, y: 40 })] }))
    expect(r.errors).toEqual([])
    expect(validateProgram(r.lines, lim).errors).toEqual([])
    const em = new EmulatorTransport({ blockMs: 1 })
    const svc = new LaserService({ listPorts: async () => [{ path: 'T', label: 't', manufacturer: null, vendorId: null, productId: null, simulated: true }], createTransport: () => em }, { statusIntervalMs: 20, silenceTimeoutMs: 1500, handshakeTimeoutMs: 500 })
    await svc.connect('T')
    const t = Date.now()
    while (svc.status() !== 'ready' && Date.now() - t < 2000) await new Promise((res) => setTimeout(res, 10))
    await svc.startJob(r.lines)
    const t2 = Date.now()
    while (svc.status() !== 'ready' && Date.now() - t2 < 3000) await new Promise((res) => setTimeout(res, 10))
    expect(svc.snapshot().lastError).toBeNull()
    expect(svc.snapshot().report!.mpos).toEqual([0, 0, 0])
    expect(em.received.filter((l) => l.startsWith('G1')).length).toBe(r.lines.filter((l) => l.startsWith('G1')).length)
    await svc.disconnect()
  })
})

describe('validation du programme', () => {
  const ok = ['G21', 'G90', 'G0 X1 Y1', 'M4 S500', 'G1 X10 Y1 F600', 'M5']
  it('accepte un programme valide', () => expect(validateProgram(ok, lim).errors).toEqual([]))
  it('refuse commandes hors liste, $, arcs, M3', () => {
    for (const bad of ['G2 X1 Y1 I1', '$H', '$100=5', 'M3 S100', 'G92 X0', 'M30', 'G1 X1 Z5 F100']) {
      expect(validateProgram([...ok.slice(0, 5), bad, 'M5'], lim).errors.length, bad).toBeGreaterThan(0)
    }
  })
  it('refuse hors course, S ou F trop grands, laser resté allumé, G1 sans vitesse', () => {
    expect(validateProgram(['G0 X500 Y1', 'M5'], lim).errors[0]).toMatch(/hors de la course/)
    expect(validateProgram(['M4 S2000', 'M5'], lim).errors[0]).toMatch(/hors limites/)
    expect(validateProgram(['G1 X1 F99999', 'M5'], lim).errors[0]).toMatch(/hors limites/)
    expect(validateProgram(['M4 S100', 'G1 X1 F100'], lim).errors.join(' ')).toMatch(/M5/)
    expect(validateProgram(['G1 X1', 'M5'], lim).errors[0]).toMatch(/avant toute vitesse/)
    expect(validateProgram(['G0 X1 Y' + '1'.repeat(90), 'M5'], lim).errors[0]).toMatch(/80/)
  })
})
