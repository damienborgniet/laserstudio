import type { Adjust, CalibPoint, Calibration } from './calibration'

/** Réglages mémorisés de la caméra. */
export interface CameraSettings {
  deviceId: string | null
  width: number
  height: number
  overlay: boolean
}
export const DEFAULT_CAMERA_SETTINGS: CameraSettings = { deviceId: null, width: 1280, height: 720, overlay: true }

/** Ce que l'interface envoie pour enregistrer une calibration : le serveur recalcule l'homographie et les erreurs. */
export interface CalibrationInput {
  cameraId: string
  cameraLabel: string
  frame: { w: number; h: number }
  points: CalibPoint[]
  adjust: Adjust
}

/** Méthodes exposées au renderer (liste blanche côté main). Le flux vidéo reste dans le renderer (getUserMedia). */
export interface CameraApi {
  getSettings(): Promise<CameraSettings>
  saveSettings(s: CameraSettings): Promise<void>
  getCalibration(cameraId: string): Promise<Calibration | null>
  saveCalibration(c: CalibrationInput): Promise<Calibration>
  deleteCalibration(cameraId: string): Promise<void>
  /** Enregistre une capture (PNG en data URL) via une boîte de dialogue « Enregistrer sous ». */
  saveCapture(pngDataUrl: string): Promise<{ saved: boolean }>
}
export const CAMERA_METHODS = ['getSettings', 'saveSettings', 'getCalibration', 'saveCalibration', 'deleteCalibration', 'saveCapture'] as const
