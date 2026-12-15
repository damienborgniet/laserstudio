// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { LaserElement } from '@/store'
import { validateProgram } from '@shared/gcode'
import { DEFAULT_IMAGE_SETTINGS, type ImageSettings } from '@shared/image'
import { emptyProfile } from '@shared/materials'
import { EmulatorTransport } from '../../../../main/dev/GrblEmulator'
import { LaserService } from '../../../../main/services/LaserService'
import { generateGcode, type GcodeInput } from './generate'
import type { Raster } from '../image/raster'

const sheet = { width: 200, height: 100, margin: 5, spacing: 5 }
const img = (p: Partial<ImageSettings> = {}): NonNullable<LaserElement['image']> => ({
  source: { dataUrl: 'data:image/png;base64,AAAA', widthPx: 10, heightPx: 10, fileName: 't.png' },
  settings: { ...DEFAULT_IMAGE_SETTINGS, overscan: 2, ...p }
})
const photo = (p: Partial<LaserElement> = {}): LaserElement => ({
  id: 'p', name: 'photo', markup: '<rect width="10" height="10"/>', viewBox: { x: 0, y: 0, w: 10, h: 10 },
  x: 20, y: 10, w: 5, h: 4, rotation: 0, operation: 'engrave', visible: true, image: img(), ...p
})
/** Grille 50 × 40 points à 0,1 mm : ligne 0 = 10 points gravés puis vide, ligne 1 vide, ligne 2 = deux niveaux. */
function raster(): Raster {
  const cols = 50, rows = 40
  const burn = new Uint8Array(cols * rows)
  for (let x = 5; x < 15; x++) burn[0 * cols + x] = 255
  for (let x = 10; x < 20; x++) burn[2 * cols + x] = 128
  for (let x = 30; x < 40; x++) burn[2 * cols + x] = 255
  return { cols, rows, left: 20, top: 10, interval: 0.1, burn }
}
const profile = (): GcodeInput['profile'] => {
  const p = emptyProfile()
  return { materialName: 'Test', thicknessMm: 3, profile: { name: 'p', cutting: { ...p.cutting, power: 80, speed: 600, passes: 1, airAssist: false }, engraving: { ...p.engraving, power: 20, speed: 3000, passes: 1, lineInterval: 0.1, mode: 'image' } } }
}
const input = (over: Partial<GcodeInput> = {}): GcodeInput => ({
  elements: [photo()], sheet, profile: profile(), area: { width: 400, height: 415 }, sMax: 1000, rapidSpeed: 6000, rasters: { p: raster() }, laserMode: true, ...over
})
const lim = { maxX: 400, maxY: 415, sMax: 1000, feedMax: 6000 }

describe('gravure de photo (trame)', () => {
  it('génère un programme valide : lignes vides ignorées, puissance suivant le niveau', () => {
    const r = generateGcode(input())
    expect(r.errors).toEqual([])
    expect(validateProgram(r.lines, lim).errors).toEqual([])
    // seules les lignes 0 et 2 contiennent des points
    expect(r.lines.filter((l) => l.startsWith('G0 X') && !l.endsWith('Y0')).length).toBe(2)
    // 20 % de 1000 = S200 pour le niveau 255 ; S100 pour le niveau 128 (≈ 50 %)
    expect(r.lines.some((l) => / S200$/.test(l))).toBe(true)
    expect(r.lines.some((l) => / S100$/.test(l))).toBe(true)
    expect(r.lines.filter((l) => /^G1 .* S[1-9]/.test(l)).length).toBe(3)
  })

  it('le laser est éteint (M5) avant chaque déplacement d\'approche et à la fin', () => {
    const r = generateGcode(input())
    r.lines.forEach((l, i) => { if (/^G0 X/.test(l) && !/Y0$/.test(l)) expect(r.lines[i - 1]).toBe('M5') })
    expect(r.lines.lastIndexOf('M5')).toBeGreaterThan(r.lines.lastIndexOf('M4 S200'))
    expect(r.lines[r.lines.length - 1]).toMatch(/^G0 X0 Y0$|^M5$/)
  })

  it('les zones sans gravure sont parcourues à puissance nulle, avec une marge de lancement', () => {
    const r = generateGcode(input())
    const row2 = r.lines.join('\n')
    expect(row2).toMatch(/G1 X\d+(\.\d+)? S0/)
    // marge : la première ligne démarre 2 mm avant le premier point (x = 20 + 0,5 = 20,5 → 18,5)
    expect(r.lines).toContain('G0 X18.5 Y89.95')
  })

  it('les lignes alternent de sens (serpentin)', () => {
    const r = generateGcode(input())
    const approach = r.lines.filter((l) => /^G0 X/.test(l) && !/Y0$/.test(l))
    const x0 = parseFloat(approach[0].slice(4)), x1 = parseFloat(approach[1].slice(4))
    expect(x1).toBeGreaterThan(x0 + 5) // la 2e ligne démarre à droite
  })

  it('les passes répètent la photo', () => {
    const p = profile()!
    p.profile.engraving.passes = 2
    const r = generateGcode(input({ profile: p }))
    expect(r.lines.filter((l) => /^M4 S/.test(l)).length).toBe(4)
    expect(r.stats.engravePasses).toBe(2)
  })

  it('le plancher de puissance relève les niveaux faibles (niveaux de gris)', () => {
    const e = photo({ image: img({ powerFloorPct: 50 }) })
    const r = generateGcode(input({ elements: [e] }))
    // niveau 128 avec plancher 50 % : 20 % × (0,5 + 0,5 × 0,502) ≈ 15 % → S150
    expect(r.lines.some((l) => / S150$/.test(l))).toBe(true)
  })

  it('refuse sans grille calculée, ou si le mode laser est désactivé ($32=0)', () => {
    expect(generateGcode(input({ rasters: {} })).errors.join(' ')).toMatch(/pas encore préparée/)
    expect(generateGcode(input({ laserMode: false })).errors.join(' ')).toMatch(/\$32=1/)
  })

  it('avertit quand le mode laser n\'est pas vérifié', () => {
    expect(generateGcode(input({ laserMode: null })).warnings.join(' ')).toMatch(/non vérifié/)
    expect(generateGcode(input({ laserMode: true })).warnings.join(' ')).not.toMatch(/\$32/)
  })

  it('refuse une photo qui sort de la zone machine', () => {
    const r = generateGcode(input({ area: { width: 20, height: 415 } }))
    expect(r.errors.join(' ')).toMatch(/dépasse la zone/)
  })

  it('combine photo et découpe : gravure d\'abord, puis découpe', () => {
    const cut: LaserElement = { ...photo(), id: 'c', name: 'c', operation: 'cut', image: undefined, x: 100, y: 10, w: 20, h: 20, markup: '<rect x="0" y="0" width="20" height="20"/>', viewBox: { x: 0, y: 0, w: 20, h: 20 } }
    const r = generateGcode(input({ elements: [photo(), cut] }))
    expect(r.errors).toEqual([])
    expect(r.lines.indexOf('M4 S200')).toBeLessThan(r.lines.indexOf('M4 S800'))
    expect(validateProgram(r.lines, lim).errors).toEqual([])
  })

  it('signale quand la liaison série est plus lente que le mouvement', () => {
    const cols = 400, rows = 100
    const burn = new Uint8Array(cols * rows)
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x += 2) burn[y * cols + x] = 255
    const p = profile()!
    p.profile.engraving.speed = 12000
    const e = photo({ w: 40, h: 10 })
    const r = generateGcode(input({ elements: [e], profile: p, rasters: { p: { cols, rows, left: 20, top: 10, interval: 0.1, burn } } }))
    expect(r.errors).toEqual([])
    expect(r.warnings.join(' ')).toMatch(/liaison série limite/)
    expect(r.stats.estSeconds).toBeGreaterThan(30)
  })

  it('pas d\'avertissement série pour un petit travail', () => {
    expect(generateGcode(input()).warnings.join(' ')).not.toMatch(/liaison série/)
  })

  it('le programme de gravure d\'une photo s\'exécute sur l\'émulateur GRBL (banc d\'essai, pas une vraie machine)', async () => {
    const r = generateGcode(input())
    expect(r.errors).toEqual([])
    const em = new EmulatorTransport({ blockMs: 1 })
    const svc = new LaserService({ listPorts: async () => [{ path: 'T', label: 't', manufacturer: null, vendorId: null, productId: null, simulated: true }], createTransport: () => em }, { statusIntervalMs: 20, silenceTimeoutMs: 1500, handshakeTimeoutMs: 500 })
    await svc.connect('T')
    const t = Date.now()
    while (svc.status() !== 'ready' && Date.now() - t < 2000) await new Promise((res) => setTimeout(res, 10))
    await svc.startJob(r.lines)
    const t2 = Date.now()
    while (svc.status() !== 'ready' && Date.now() - t2 < 4000) await new Promise((res) => setTimeout(res, 10))
    // le dernier rapport d'état peut précéder de peu la fin du dernier mouvement : on attend qu'il l'atteigne
    const t3 = Date.now()
    while (svc.snapshot().report?.mpos?.[0] !== 0 && Date.now() - t3 < 1500) await new Promise((res) => setTimeout(res, 20))
    expect(svc.snapshot().lastError).toBeNull()
    expect(svc.snapshot().report!.mpos).toEqual([0, 0, 0])
    expect(em.received.filter((l) => l.startsWith('G1')).length).toBe(r.lines.filter((l) => l.startsWith('G1')).length)
    expect(em.received[em.received.length - 1]).toMatch(/^G0 X0 Y0$|^M5$/)
    await svc.disconnect()
  })

  it('refuse un programme trop long', () => {
    const cols = 800, rows = 800
    const burn = new Uint8Array(cols * rows)
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x += 2) burn[y * cols + x] = 255
    const e = photo({ w: 80, h: 80 })
    const r = generateGcode(input({ elements: [e], rasters: { p: { cols, rows, left: 20, top: 10, interval: 0.1, burn } } }))
    expect(r.errors.join(' ')).toMatch(/trop long/)
  })
})
