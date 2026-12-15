import { describe, expect, it } from 'vitest'
import { burnCoverage, DEFAULT_IMAGE_SETTINGS, normalizeImageSettings, rowRuns, toBurn, type ImageSettings } from './image'

/** Image grise uniforme, opaque. */
function flat(w: number, h: number, gray: number, alpha = 255): Uint8ClampedArray {
  const px = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < w * h; i++) { px[i * 4] = gray; px[i * 4 + 1] = gray; px[i * 4 + 2] = gray; px[i * 4 + 3] = alpha }
  return px
}
/** Dégradé horizontal du noir au blanc. */
function ramp(w: number, h: number): Uint8ClampedArray {
  const px = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = Math.round((x / (w - 1)) * 255), i = (y * w + x) * 4
    px[i] = v; px[i + 1] = v; px[i + 2] = v; px[i + 3] = 255
  }
  return px
}
const S = (p: Partial<ImageSettings>): ImageSettings => ({ ...DEFAULT_IMAGE_SETTINGS, ...p })

describe('toBurn', () => {
  it('seuil : le noir brûle, le blanc non', () => {
    expect([...toBurn(flat(2, 2, 0), 2, 2, S({ mode: 'threshold' }))]).toEqual([255, 255, 255, 255])
    expect([...toBurn(flat(2, 2, 255), 2, 2, S({ mode: 'threshold' }))]).toEqual([0, 0, 0, 0])
  })

  it('seuil : une valeur plus haute grave davantage', () => {
    const g = flat(1, 1, 100)
    expect(toBurn(g, 1, 1, S({ mode: 'threshold', threshold: 60 }))[0]).toBe(0)
    expect(toBurn(g, 1, 1, S({ mode: 'threshold', threshold: 140 }))[0]).toBe(255)
  })

  it('inversion : on grave le clair', () => {
    expect(toBurn(flat(1, 1, 255), 1, 1, S({ mode: 'threshold', invert: true }))[0]).toBe(255)
    expect(toBurn(flat(1, 1, 0), 1, 1, S({ mode: 'threshold', invert: true }))[0]).toBe(0)
  })

  it('les pixels transparents ne brûlent jamais, même en négatif', () => {
    const t = flat(2, 1, 0, 0)
    expect([...toBurn(t, 2, 1, S({ mode: 'threshold' }))]).toEqual([0, 0])
    expect([...toBurn(t, 2, 1, S({ mode: 'floyd', invert: true }))]).toEqual([0, 0])
    expect([...toBurn(t, 2, 1, S({ mode: 'grayscale', invert: true }))]).toEqual([0, 0])
  })

  it('la luminosité éclaircit, le contraste écarte les tons', () => {
    const g = flat(1, 1, 120)
    const base = toBurn(g, 1, 1, S({ mode: 'grayscale', levels: 64 }))[0]
    expect(toBurn(g, 1, 1, S({ mode: 'grayscale', levels: 64, brightness: 30 }))[0]).toBeLessThan(base)
    expect(toBurn(g, 1, 1, S({ mode: 'grayscale', levels: 64, contrast: 60 }))[0]).toBeGreaterThan(base)
  })

  it('le gamma > 1 éclaircit les tons moyens', () => {
    const g = flat(1, 1, 128)
    expect(toBurn(g, 1, 1, S({ mode: 'grayscale', levels: 64, gamma: 2 }))[0]).toBeLessThan(toBurn(g, 1, 1, S({ mode: 'grayscale', levels: 64, gamma: 1 }))[0])
  })

  it('niveaux de gris : le nombre de niveaux est respecté', () => {
    const out = toBurn(ramp(256, 1), 256, 1, S({ mode: 'grayscale', levels: 4 }))
    expect(new Set(out).size).toBeLessThanOrEqual(4)
    expect(out[0]).toBe(255)
    expect(out[255]).toBe(0)
  })

  it.each(['floyd', 'atkinson', 'ordered'] as const)('tramage %s : binaire et fidèle à la densité moyenne', (mode) => {
    const w = 64, h = 64
    const g = flat(w, h, 128) // gris moyen : environ la moitié des points
    const out = toBurn(g, w, h, S({ mode }))
    expect(new Set(out).size).toBeLessThanOrEqual(2)
    expect(burnCoverage(out)).toBeGreaterThan(0.4)
    expect(burnCoverage(out)).toBeLessThan(0.6)
  })

  it('tramage Floyd-Steinberg : la densité suit la nuance (tons clairs peu gravés, tons sombres très gravés)', () => {
    const light = burnCoverage(toBurn(flat(64, 64, 220), 64, 64, S({ mode: 'floyd' })))
    const dark = burnCoverage(toBurn(flat(64, 64, 40), 64, 64, S({ mode: 'floyd' })))
    expect(light).toBeGreaterThan(0.05)
    expect(light).toBeLessThan(0.25)
    expect(dark).toBeGreaterThan(0.75)
  })

  it('Atkinson laisse les hautes lumières plus propres que Floyd-Steinberg', () => {
    const a = burnCoverage(toBurn(flat(64, 64, 235), 64, 64, S({ mode: 'atkinson' })))
    const f = burnCoverage(toBurn(flat(64, 64, 235), 64, 64, S({ mode: 'floyd' })))
    expect(a).toBeLessThanOrEqual(f)
  })

  it('le résultat est déterministe', () => {
    const g = ramp(40, 20)
    expect([...toBurn(g, 40, 20, S({ mode: 'floyd' }))]).toEqual([...toBurn(g, 40, 20, S({ mode: 'floyd' }))])
  })
})

describe('normalizeImageSettings', () => {
  it('borne et complète les valeurs', () => {
    const n = normalizeImageSettings({ brightness: 999, contrast: -999, gamma: 0, threshold: 1000, lineInterval: 0, levels: 1, overscan: 99, mode: 'nimporte' as never })
    expect(n.brightness).toBe(100)
    expect(n.contrast).toBe(-100)
    expect(n.gamma).toBe(0.3)
    expect(n.threshold).toBe(255)
    expect(n.lineInterval).toBe(0.03)
    expect(n.levels).toBe(2)
    expect(n.overscan).toBe(10)
    expect(n.mode).toBe(DEFAULT_IMAGE_SETTINGS.mode)
  })
  it('accepte null et les valeurs non numériques', () => {
    expect(normalizeImageSettings(null)).toEqual(DEFAULT_IMAGE_SETTINGS)
    expect(normalizeImageSettings({ brightness: NaN as never }).brightness).toBe(0)
  })
})

describe('rowRuns', () => {
  it('regroupe les points de même niveau et ignore les zéros', () => {
    const row = new Uint8Array([0, 255, 255, 0, 0, 128, 128, 128, 255])
    expect(rowRuns(row, 9, 0)).toEqual([
      { x0: 1, x1: 3, level: 255 },
      { x0: 5, x1: 8, level: 128 },
      { x0: 8, x1: 9, level: 255 }
    ])
  })
  it('lit la bonne ligne', () => {
    const img = new Uint8Array([0, 0, 255, 0])
    expect(rowRuns(img, 2, 1)).toEqual([{ x0: 0, x1: 1, level: 255 }])
    expect(rowRuns(img, 2, 0)).toEqual([])
  })
})

import { autoLevels } from './image'
describe('autoLevels', () => {
  it('une image terne et claire est assombrie et contrastée', () => {
    const px = new Uint8ClampedArray(100 * 4)
    for (let i = 0; i < 100; i++) { const v = 150 + Math.round((i / 99) * 60); px[i * 4] = v; px[i * 4 + 1] = v; px[i * 4 + 2] = v; px[i * 4 + 3] = 255 }
    const r = autoLevels(px)
    expect(r.contrast).toBeGreaterThan(40)
    expect(r.brightness).toBeLessThan(-20)
  })
  it('une image déjà bien étalée ne change presque pas', () => {
    const px = new Uint8ClampedArray(256 * 4)
    for (let i = 0; i < 256; i++) { px[i * 4] = i; px[i * 4 + 1] = i; px[i * 4 + 2] = i; px[i * 4 + 3] = 255 }
    const r = autoLevels(px)
    expect(Math.abs(r.brightness)).toBeLessThan(8)
    expect(r.contrast).toBeLessThan(12)
  })
  it('ignore les pixels transparents et ne plante pas sur une image vide', () => {
    expect(autoLevels(new Uint8ClampedArray(40))).toEqual({ brightness: 0, contrast: 0 })
  })
})
