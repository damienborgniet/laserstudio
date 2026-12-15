import { BrowserWindow, ipcMain } from 'electron'
import { BAUD_RATES, IPC, LASER_METHODS, USER_ERR } from '../shared/api'
import { LaserError, type LaserService } from './services/LaserService'

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/**
 * Canal IPC du laser : liste blanche de méthodes aux arguments contrôlés. L'interface ne peut envoyer ni G-code libre ni
 * commande « $ » : les déplacements, le tracé et l'air assist sont fabriqués côté serveur à partir de nombres validés,
 * puis re-vérifiés (limites, état de la machine) par LaserService.
 */
export function registerLaserIpc(laser: LaserService): void {
  ipcMain.handle(IPC.laser, async (_event, method: unknown, args: unknown) => {
    try {
      if (typeof method !== 'string' || !(LASER_METHODS as readonly string[]).includes(method) || !Array.isArray(args)) throw new LaserError('Appel invalide.')
      switch (method) {
        case 'listPorts': return await laser.listPorts()
        case 'connect': {
          const path = args[0]
          const baud = args[1] === undefined ? 115200 : args[1]
          if (typeof path !== 'string' || !/^[\w.\-/\\:]{1,200}$/.test(path)) throw new LaserError('Port invalide.')
          if (typeof baud !== 'number' || !(BAUD_RATES as readonly number[]).includes(baud)) throw new LaserError('Vitesse de liaison non autorisée.')
          return await laser.connect(path, baud)
        }
        case 'disconnect': return await laser.disconnect()
        case 'snapshot': return laser.snapshot()
        case 'jog':
          if (!isNum(args[0]) || !isNum(args[1]) || !isNum(args[2])) throw new LaserError('Déplacement invalide.')
          return await laser.jog(args[0], args[1], args[2])
        case 'goTo':
          if (!isNum(args[0]) || !isNum(args[1]) || !isNum(args[2])) throw new LaserError('Destination invalide.')
          return await laser.goTo(args[0], args[1], args[2])
        case 'setOrigin': return await laser.setOrigin()
        case 'setAir':
          if (typeof args[0] !== 'boolean') throw new LaserError('Valeur invalide.')
          return await laser.setAir(args[0])
        case 'stop': return await laser.stop()
        case 'pause': return laser.pauseJob()
        case 'resume': return laser.resumeJob()
        case 'prepareJob': {
          const lines = args[0]
          if (!Array.isArray(lines) || lines.length === 0 || lines.length > 500_000 || !lines.every((l) => typeof l === 'string' && l.length <= 200)) throw new LaserError('Programme invalide.')
          return laser.prepareJob(lines as string[])
        }
        case 'startPrepared':
          if (typeof args[0] !== 'string' || args[0].length > 100) throw new LaserError('Jeton invalide.')
          laser.startPrepared(args[0])
          return
        case 'trace': {
          const pts = args[0]
          if (!Array.isArray(pts) || !pts.every((s) => Array.isArray(s)) || !isNum(args[1]) || !(args[2] === null || isNum(args[2]))) throw new LaserError('Tracé invalide.')
          return await laser.trace(pts as Array<Array<[number, number]>>, args[1], args[2] as number | null)
        }
      }
    } catch (e) {
      if (e instanceof LaserError) throw new Error(USER_ERR + e.message)
      console.error('[laser]', e)
      throw new Error(USER_ERR + 'Erreur interne de communication.')
    }
  })

  // Pousse l'état à toutes les fenêtres (au plus ~10 fois par seconde, le dernier état n'est jamais perdu).
  let pending = false
  laser.on('snapshot', () => {
    if (pending) return
    pending = true
    setTimeout(() => {
      pending = false
      const snap = laser.snapshot()
      for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(IPC.laserSnapshot, snap)
    }, 100)
  })
}
