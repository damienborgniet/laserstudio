import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { applyH } from '../../shared/calibration'
import { DatabaseService } from './DatabaseService'
import { CalibrationService } from './CalibrationService'

let dir: string, db: DatabaseService, svc: CalibrationService
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'ls-cal-')); db = new DatabaseService(join(dir, 'a.sqlite')); svc = new CalibrationService(db) })
afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })

const M2I = [0.0021, 0.0004, 0.08, -0.0002, -0.0019, 0.92, 0.00001, 0.000008, 1]
const pts = (xy: Array<[number, number]>) => xy.map(([x, y]) => { const [u, v] = applyH(M2I, x, y)!; return { u, v, x, y } })
const input = (over = {}) => ({ cameraId: 'cam-1', cameraLabel: 'Webcam', frame: { w: 1280, h: 720 }, points: pts([[0, 0], [300, 0], [300, 200], [0, 200]]), adjust: { dx: 0, dy: 0, scalePct: 0 }, ...over })

describe('réglages caméra', () => {
  it('valeurs par défaut puis mémorisation', () => {
    expect(svc.getSettings()).toEqual({ deviceId: null, width: 1280, height: 720, overlay: true })
    svc.saveSettings({ deviceId: 'abc', width: 1920, height: 1080, overlay: false })
    expect(svc.getSettings()).toEqual({ deviceId: 'abc', width: 1920, height: 1080, overlay: false })
  })
  it('refuse les valeurs absurdes', () => {
    expect(() => svc.saveSettings({ deviceId: 'a', width: 1e9, height: 100, overlay: true })).toThrow(/invalide/)
    expect(() => svc.saveSettings(null)).toThrow()
  })
})

describe('calibrations', () => {
  it('recalcule l’homographie côté serveur et la retrouve', () => {
    const c = svc.saveCalibration(input())
    expect(c.rmsMm).toBeLessThan(1e-4)
    expect(c.h).toHaveLength(9)
    expect(svc.getCalibration('cam-1')).toEqual(c)
    expect(svc.getCalibration('autre')).toBeNull()
  })
  it('une nouvelle calibration remplace l’ancienne (recalibration) et peut être supprimée', () => {
    svc.saveCalibration(input())
    svc.saveCalibration(input({ adjust: { dx: 2, dy: 0, scalePct: 1 } }))
    expect(db.get<{ n: number }>('SELECT COUNT(*) n FROM camera_calibrations')!.n).toBe(1)
    expect(svc.getCalibration('cam-1')!.adjust.dx).toBe(2)
    svc.deleteCalibration('cam-1')
    expect(svc.getCalibration('cam-1')).toBeNull()
  })
  it('ignore une homographie fournie par l’interface', () => {
    const c = svc.saveCalibration({ ...input(), h: [1, 0, 0, 0, 1, 0, 0, 0, 1], rmsMm: 0 })
    expect(c.h[0]).not.toBe(1)
  })
  it('refuse points insuffisants, alignés, hors image, ordre faux, réglages hors limites', () => {
    expect(() => svc.saveCalibration(input({ points: pts([[0, 0], [300, 0], [300, 200]]) }))).toThrow(/4 à 12/)
    expect(() => svc.saveCalibration(input({ points: pts([[0, 0], [100, 0], [200, 0], [300, 0]]) }))).toThrow(/alignés/)
    expect(() => svc.saveCalibration(input({ points: [{ u: 3, v: 0, x: 0, y: 0 }, ...pts([[300, 0], [300, 200], [0, 200]])] }))).toThrow(/invalide/)
    const p = pts([[0, 0], [300, 0], [300, 200], [0, 200]])
    const swapped = [{ ...p[0], x: 300, y: 0 }, { ...p[1], x: 0, y: 0 }, p[2], p[3]]
    expect(() => svc.saveCalibration(input({ points: swapped }))).toThrow(/refusée|incohérente/)
    expect(() => svc.saveCalibration(input({ adjust: { dx: 999, dy: 0, scalePct: 0 } }))).toThrow(/invalide/)
    expect(() => svc.saveCalibration(input({ cameraId: '' }))).toThrow(/invalide/)
  })
})
