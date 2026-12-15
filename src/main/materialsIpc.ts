import { BrowserWindow, dialog, ipcMain } from 'electron'
import { readFile, rm, stat, writeFile } from 'node:fs/promises'
import { IPC, MATERIAL_METHODS, USER_ERR } from '../shared/api'
import type { DatabaseService } from './services/DatabaseService'
import { MaterialService, ValidationError } from './services/MaterialService'

/** Enregistre le canal IPC des matériaux. Les erreurs de validation sont lisibles ; les autres sont masquées. */
export function registerMaterialsIpc(database: DatabaseService, s: MaterialService): void {
  ipcMain.handle(IPC.materials, async (event, method: unknown, args: unknown) => {
    try {
      if (typeof method !== 'string' || !(MATERIAL_METHODS as readonly string[]).includes(method) || !Array.isArray(args)) throw new ValidationError('Appel invalide.')
      const win = BrowserWindow.fromWebContents(event.sender) ?? undefined
      const a = args as never[]
      switch (method) {
        case 'list': return s.list()
        case 'createMaterial': return s.createMaterial(a[0])
        case 'updateMaterial': return s.updateMaterial(a[0], a[1])
        case 'deleteMaterial': return s.deleteMaterial(a[0])
        case 'duplicateMaterial': return s.duplicateMaterial(a[0])
        case 'toggleMaterialFavorite': return s.toggleFavorite('material', a[0])
        case 'addThickness': return s.addThickness(a[0], a[1])
        case 'deleteThickness': return s.deleteThickness(a[0])
        case 'createProfile': return s.createProfile(a[0], a[1])
        case 'updateProfile': return s.updateProfile(a[0], a[1])
        case 'deleteProfile': return s.deleteProfile(a[0])
        case 'duplicateProfile': return s.duplicateProfile(a[0])
        case 'toggleProfileFavorite': return s.toggleFavorite('profile', a[0])
        case 'exportProfiles': {
          const data = s.exportData()
          const opts = { title: 'Exporter les profils', defaultPath: 'profils-atelier-laser.json', filters: [{ name: 'Profils Atelier Laser', extensions: ['json'] }] }
          const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
          if (r.canceled || !r.filePath) return { saved: false, count: 0 }
          await writeFile(r.filePath, JSON.stringify(data, null, 2), 'utf-8')
          return { saved: true, count: data.materials.reduce((n, m) => n + m.thicknesses.reduce((k, t) => k + t.profiles.length, 0), 0) }
        }
        case 'importProfiles': {
          const opts = { title: 'Importer des profils', properties: ['openFile' as const], filters: [{ name: 'Profils Atelier Laser', extensions: ['json'] }] }
          const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
          if (r.canceled || !r.filePaths[0]) return { imported: false, materials: 0, profiles: 0, errors: [] }
          if ((await stat(r.filePaths[0])).size > 5 * 1024 * 1024) throw new ValidationError('Fichier trop volumineux.')
          let parsed: unknown
          try {
            parsed = JSON.parse(await readFile(r.filePaths[0], 'utf-8'))
          } catch {
            throw new ValidationError('Fichier JSON illisible.')
          }
          return { imported: true, ...s.importData(parsed) }
        }
        case 'backup': {
          const opts = { title: 'Sauvegarder la base de données', defaultPath: 'atelier-laser-sauvegarde.sqlite', filters: [{ name: 'Base SQLite', extensions: ['sqlite'] }] }
          const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
          if (r.canceled || !r.filePath) return null
          await rm(r.filePath, { force: true })
          database.backupTo(r.filePath)
          return { path: r.filePath }
        }
      }
    } catch (e) {
      if (e instanceof ValidationError) throw new Error(USER_ERR + e.message)
      console.error('[materials]', e)
      throw new Error(USER_ERR + 'Erreur interne de la base de données.')
    }
  })
}
