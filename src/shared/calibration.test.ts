import { describe, expect, it } from 'vitest'
import { adjustPoint, applyH, calibrate, CalibrationError, fitHomography, imageToMachine, invertH, machineToImage, quality, type CalibPoint } from './calibration'

/** Caméra fictive : vraie homographie machine → image, pour fabriquer des points de test. */
const trueM2I = [0.0021, 0.0004, 0.08, -0.0002, -0.0019, 0.92, 0.00001, 0.000008, 1]
const toImage = (x: number, y: number): [number, number] => applyH(trueM2I, x, y)!
const mk = (xy: Array<[number, number]>, noise = 0): CalibPoint[] =>
  xy.map(([x, y], i) => { const [u, v] = toImage(x, y); return { u: u + (i % 2 ? noise : -noise), v: v + noise / 2, x, y } })
const corners: Array<[number, number]> = [[0, 0], [300, 0], [300, 200], [0, 200]]

describe('calibration par homographie', () => {
  it('retrouve exactement la transformation avec 4 points', () => {
    const c = calibrate(mk(corners))
    expect(c.rmsMm).toBeLessThan(1e-6)
    const [x, y] = applyH(c.h, ...toImage(120, 80))!
    expect(x).toBeCloseTo(120, 3)
    expect(y).toBeCloseTo(80, 3)
  })

  it('moindres carrés avec 6 points et un peu de bruit : erreur faible et mesurée', () => {
    const c = calibrate(mk([...corners, [150, 100], [60, 160]], 0.0004))
    expect(c.rmsMm).toBeGreaterThan(0.01)
    expect(c.rmsMm).toBeLessThan(1.5)
    expect(quality(c.rmsMm).ok).toBe(true)
    expect(c.errors).toHaveLength(6)
    const [x, y] = applyH(c.h, ...toImage(250, 40))!
    expect(Math.hypot(x - 250, y - 40)).toBeLessThan(2)
  })

  it('aller-retour image ↔ machine', () => {
    const c = calibrate(mk(corners))
    const cal = { h: c.h, adjust: { dx: 0, dy: 0, scalePct: 0 } }
    const [u, v] = machineToImage(cal, 77, 33, [150, 100])!
    const [x, y] = imageToMachine(cal, u, v)!
    expect(x).toBeCloseTo(77, 3)
    expect(y).toBeCloseTo(33, 3)
    expect(applyH(invertH(c.h)!, ...applyH(c.h, 0.3, 0.4)!)).toEqual([expect.closeTo(0.3, 6), expect.closeTo(0.4, 6)])
  })

  it('le réglage manuel décale et met à l’échelle autour du centre', () => {
    expect(adjustPoint([100, 100], { dx: 5, dy: -2, scalePct: 0 }, [150, 100])).toEqual([105, 98])
    const p = adjustPoint([250, 100], { dx: 0, dy: 0, scalePct: 10 }, [150, 100])
    expect(p[0]).toBeCloseTo(260, 6)
    expect(p[1]).toBeCloseTo(100, 6)
  })

  it('refuse trop peu de points, points alignés ou superposés, valeurs invalides', () => {
    expect(() => calibrate(mk(corners.slice(0, 3)))).toThrow(CalibrationError)
    expect(() => calibrate(mk([[0, 0], [100, 0], [200, 0], [300, 0]]))).toThrow(/alignés/)
    expect(() => calibrate(mk([[10, 10], [10, 10], [10, 10], [10, 10]]))).toThrow(CalibrationError)
    expect(() => calibrate([{ u: 2, v: 0, x: 0, y: 0 }, ...mk(corners.slice(1))])).toThrow(/invalide/)
    expect(() => calibrate([{ u: NaN, v: 0, x: 0, y: 0 }, ...mk(corners.slice(1))])).toThrow(/invalide/)
  })

  it('détecte des points cliqués dans le mauvais ordre : erreur résiduelle énorme', () => {
    const pts = mk(corners)
    const swapped = [{ ...pts[0], x: pts[1].x, y: pts[1].y }, { ...pts[1], x: pts[0].x, y: pts[0].y }, pts[2], pts[3]]
    let bad = false
    try {
      bad = calibrate(swapped).rmsMm > 10
    } catch (e) {
      bad = e instanceof CalibrationError
    }
    expect(bad).toBe(true)
  })

  it('qualité lisible', () => {
    expect(quality(0.4).label).toBe('Bonne')
    expect(quality(2).ok).toBe(true)
    expect(quality(8).ok).toBe(false)
  })

  it('fitHomography seul exige 4 points', () => {
    expect(() => fitHomography(mk(corners).slice(0, 2))).toThrow(/au moins 4/)
  })
})
