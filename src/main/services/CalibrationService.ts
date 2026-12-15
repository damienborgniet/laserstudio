import { calibrate, CalibrationError, MAX_POINTS, MIN_POINTS, type Calibration } from '../../shared/calibration'
import { DEFAULT_CAMERA_SETTINGS, type CalibrationInput, type CameraSettings } from '../../shared/camera'
import type { DatabaseService } from './DatabaseService'
import { ValidationError } from './MaterialService'

/** Au-delà, la calibration est manifestement fausse (points cliqués dans le mauvais ordre, mauvaise référence…). */
export const MAX_SAVABLE_RMS_MM = 10

const fail = (m: string): never => {
  throw new ValidationError(m)
}
const num = (v: unknown, min: number, max: number, label: string): number => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) return fail(`${label} : valeur invalide.`)
  return v
}

/** Persistance des réglages caméra et des calibrations (une par caméra) ; l'homographie est toujours recalculée ici. */
export class CalibrationService {
  constructor(private readonly d: DatabaseService) {}

  getSettings(): CameraSettings {
    const row = this.d.get<{ value: string }>("SELECT value FROM camera_settings WHERE key='main'")
    if (!row) return { ...DEFAULT_CAMERA_SETTINGS }
    try {
      const s = JSON.parse(row.value) as Partial<CameraSettings>
      return {
        deviceId: typeof s.deviceId === 'string' ? s.deviceId : null,
        width: typeof s.width === 'number' ? s.width : DEFAULT_CAMERA_SETTINGS.width,
        height: typeof s.height === 'number' ? s.height : DEFAULT_CAMERA_SETTINGS.height,
        overlay: s.overlay !== false
      }
    } catch {
      return { ...DEFAULT_CAMERA_SETTINGS }
    }
  }

  saveSettings(raw: unknown): void {
    const s = raw as Partial<CameraSettings> | null
    if (!s || typeof s !== 'object') return fail('Réglages invalides.')
    const out: CameraSettings = {
      deviceId: s.deviceId === null || s.deviceId === undefined ? null : typeof s.deviceId === 'string' && s.deviceId.length <= 500 ? s.deviceId : fail('Identifiant de caméra invalide.'),
      width: num(s.width, 160, 7680, 'Largeur'),
      height: num(s.height, 120, 4320, 'Hauteur'),
      overlay: Boolean(s.overlay)
    }
    this.d.run("INSERT INTO camera_settings (key, value) VALUES ('main', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(out))
  }

  getCalibration(cameraId: unknown): Calibration | null {
    const id = typeof cameraId === 'string' && cameraId.length > 0 && cameraId.length <= 500 ? cameraId : fail('Caméra invalide.')
    const row = this.d.get<{ data: string }>('SELECT data FROM camera_calibrations WHERE name=?', id)
    if (!row) return null
    try {
      return JSON.parse(row.data) as Calibration
    } catch {
      return null
    }
  }

  saveCalibration(raw: unknown): Calibration {
    const c = raw as Partial<CalibrationInput> | null
    if (!c || typeof c !== 'object') return fail('Calibration invalide.')
    const cameraId = typeof c.cameraId === 'string' && c.cameraId.length > 0 && c.cameraId.length <= 500 ? c.cameraId : fail('Caméra invalide.')
    const cameraLabel = typeof c.cameraLabel === 'string' ? c.cameraLabel.slice(0, 200) : ''
    const fr = c.frame as { w?: unknown; h?: unknown } | undefined
    const frame = { w: num(fr?.w, 16, 20000, 'Largeur du cadre'), h: num(fr?.h, 16, 20000, 'Hauteur du cadre') }
    if (!Array.isArray(c.points) || c.points.length < MIN_POINTS || c.points.length > MAX_POINTS) return fail(`Il faut de ${MIN_POINTS} à ${MAX_POINTS} points de référence.`)
    const points = c.points.map((p) => ({ u: num(p?.u, 0, 1, 'Point u'), v: num(p?.v, 0, 1, 'Point v'), x: num(p?.x, -2000, 2000, 'Point X'), y: num(p?.y, -2000, 2000, 'Point Y') }))
    const a = c.adjust as { dx?: unknown; dy?: unknown; scalePct?: unknown } | undefined
    const adjust = { dx: num(a?.dx ?? 0, -200, 200, 'Décalage X'), dy: num(a?.dy ?? 0, -200, 200, 'Décalage Y'), scalePct: num(a?.scalePct ?? 0, -30, 30, 'Échelle') }
    let fit
    try {
      fit = calibrate(points)
    } catch (e) {
      if (e instanceof CalibrationError) return fail(e.message)
      throw e
    }
    if (fit.rmsMm > MAX_SAVABLE_RMS_MM) return fail(`Erreur résiduelle de ${fit.rmsMm.toFixed(1)} mm : calibration refusée. Vérifiez que chaque point cliqué correspond bien à ses coordonnées.`)
    const cal: Calibration = { version: 1, cameraId, cameraLabel, frame, points, h: fit.h, rmsMm: fit.rmsMm, maxMm: fit.maxMm, createdAt: new Date().toISOString(), adjust }
    this.d.run('DELETE FROM camera_calibrations WHERE name=?', cameraId)
    this.d.run('INSERT INTO camera_calibrations (name, data) VALUES (?, ?)', cameraId, JSON.stringify(cal))
    return cal
  }

  deleteCalibration(cameraId: unknown): void {
    const id = typeof cameraId === 'string' && cameraId.length <= 500 ? cameraId : fail('Caméra invalide.')
    this.d.run('DELETE FROM camera_calibrations WHERE name=?', id)
  }
}
