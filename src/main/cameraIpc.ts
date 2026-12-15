import { BrowserWindow, dialog, ipcMain } from 'electron'
import { writeFile } from 'node:fs/promises'
import { CAMERA_METHODS } from '../shared/camera'
import { IPC, USER_ERR } from '../shared/api'
import type { CalibrationService } from './services/CalibrationService'
import { ValidationError } from './services/MaterialService'

const PNG_PREFIX = 'data:image/png;base64,'
const MAX_CAPTURE_BYTES = 40 * 1024 * 1024

/** Canal IPC de la caméra : réglages, calibration et enregistrement d'une capture. Le flux vidéo ne passe pas par ici. */
export function registerCameraIpc(s: CalibrationService): void {
  ipcMain.handle(IPC.camera, async (event, method: unknown, args: unknown) => {
    try {
      if (typeof method !== 'string' || !(CAMERA_METHODS as readonly string[]).includes(method) || !Array.isArray(args)) throw new ValidationError('Appel invalide.')
      const win = BrowserWindow.fromWebContents(event.sender) ?? undefined
      switch (method) {
        case 'getSettings': return s.getSettings()
        case 'saveSettings': return s.saveSettings(args[0])
        case 'getCalibration': return s.getCalibration(args[0])
        case 'saveCalibration': return s.saveCalibration(args[0])
        case 'deleteCalibration': return s.deleteCalibration(args[0])
        case 'saveCapture': {
          const url = args[0]
          if (typeof url !== 'string' || !url.startsWith(PNG_PREFIX)) throw new ValidationError('Image invalide.')
          const buf = Buffer.from(url.slice(PNG_PREFIX.length), 'base64')
          if (buf.length < 8 || buf.length > MAX_CAPTURE_BYTES || buf.readUInt32BE(0) !== 0x89504e47) throw new ValidationError('Image PNG invalide.')
          const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19)
          const opts = { title: 'Enregistrer la capture', defaultPath: `capture-${stamp}.png`, filters: [{ name: 'Image PNG', extensions: ['png'] }] }
          const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
          if (r.canceled || !r.filePath) return { saved: false }
          await writeFile(r.filePath, buf)
          return { saved: true }
        }
      }
    } catch (e) {
      if (e instanceof ValidationError) throw new Error(USER_ERR + e.message)
      console.error('[camera]', e)
      throw new Error(USER_ERR + "Erreur interne de l'appareil photo.")
    }
  })
}
