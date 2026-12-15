import { BrowserWindow, dialog, ipcMain } from 'electron'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { IPC, PROJECT_METHODS, USER_ERR } from '../shared/api'
import { PROJECT_EXT } from '../shared/projects'
import { ValidationError } from './services/MaterialService'
import { MAX_DOC_BYTES } from './services/projectDoc'
import type { ProjectService, RecoveryStore } from './services/ProjectService'

const safeName = (n: string): string => n.replace(/[\\/:*?"<>|]+/g, '_').trim().slice(0, 80) || 'projet'

/** Canal IPC des projets. Les erreurs de validation sont lisibles ; les autres sont masquées. */
export function registerProjectsIpc(s: ProjectService, recovery: RecoveryStore, state: { dirty: boolean }): void {
  ipcMain.handle(IPC.projects, async (event, method: unknown, args: unknown) => {
    try {
      if (typeof method !== 'string' || !(PROJECT_METHODS as readonly string[]).includes(method) || !Array.isArray(args)) throw new ValidationError('Appel invalide.')
      const win = BrowserWindow.fromWebContents(event.sender) ?? undefined
      const a = args as never[]
      const int = (v: unknown): number => {
        if (typeof v !== 'number' || !Number.isInteger(v)) throw new ValidationError('Identifiant invalide.')
        return v
      }
      switch (method) {
        case 'list': return s.list()
        case 'open': return s.open(int(a[0]))
        case 'save': return s.save(a[0], a[1] === null ? null : int(a[1]))
        case 'rename': return s.rename(int(a[0]), String(a[1]))
        case 'duplicate': return s.duplicate(int(a[0]))
        case 'remove': return s.remove(int(a[0]))
        case 'toggleFavorite': return s.toggleFavorite(int(a[0]))
        case 'exportProject': {
          const doc = s.open(int(a[0]))
          const opts = { title: 'Exporter le projet', defaultPath: `${safeName(doc.name)}.${PROJECT_EXT}`, filters: [{ name: 'Projet Laser Studio', extensions: [PROJECT_EXT] }] }
          const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
          if (r.canceled || !r.filePath) return { saved: false }
          const { id: _id, ...file } = doc
          void _id
          await writeFile(r.filePath, JSON.stringify(file), 'utf-8')
          return { saved: true }
        }
        case 'importProject': {
          const opts = { title: 'Importer un projet', properties: ['openFile' as const], filters: [{ name: 'Projet Laser Studio', extensions: [PROJECT_EXT] }] }
          const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
          if (r.canceled || !r.filePaths[0]) return { imported: false }
          if ((await stat(r.filePaths[0])).size > MAX_DOC_BYTES) throw new ValidationError('Fichier trop volumineux.')
          let parsed: unknown
          try {
            parsed = JSON.parse(await readFile(r.filePaths[0], 'utf-8'))
          } catch {
            throw new ValidationError('Fichier de projet illisible.')
          }
          return { imported: true, ...s.importDocument(parsed) }
        }
        case 'writeRecovery': return recovery.write(a[0])
        case 'readRecovery': return recovery.read()
        case 'clearRecovery': return recovery.clear()
        case 'setDirty': state.dirty = a[0] === true; return
        case 'listTemplates': return s.listTemplates()
        case 'saveTemplate': return s.saveTemplate(a[0])
        case 'renameTemplate': return s.renameTemplate(int(a[0]), String(a[1]))
        case 'deleteTemplate': return s.deleteTemplate(int(a[0]))
      }
    } catch (e) {
      if (e instanceof ValidationError) throw new Error(USER_ERR + e.message)
      console.error('[projects]', e)
      throw new Error(USER_ERR + 'Erreur interne de la base de données.')
    }
  })
}
