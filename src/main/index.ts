import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { readFile, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { IPC, type OpenedFile } from '../shared/api'
import { DatabaseService } from './services/DatabaseService'
import { MaterialService } from './services/MaterialService'
import { registerMaterialsIpc } from './materialsIpc'
import { registerProjectsIpc } from './projectsIpc'
import { registerLaserIpc } from './laserIpc'
import { LaserService } from './services/LaserService'
import { SerialService } from './services/SerialService'
import { ProjectService, RecoveryStore } from './services/ProjectService'

const MAX_SVG_BYTES = 20 * 1024 * 1024

/** Modifications non enregistrées côté renderer (confirmation à la fermeture). */
const projectState = { dirty: false }

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#15191F',
    title: 'Laser Studio',
    autoHideMenuBar: true,
    show: false,
    // Barre de titre intégrée au design : seuls les boutons système (réduire, agrandir, fermer)
    // restent, dessinés aux couleurs de l'application. Conserve le redimensionnement et les
    // dispositions d'ancrage de Windows 11.
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#15191F', symbolColor: '#F3F5F7', height: 56 },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  })

  win.on('close', (e) => {
    if (!projectState.dirty) return
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning',
      title: 'Laser Studio',
      message: 'Des modifications ne sont pas enregistrées.',
      detail: 'Une copie de récupération sera proposée au prochain démarrage.',
      buttons: ['Annuler', 'Quitter quand même'],
      defaultId: 0,
      cancelId: 0
    })
    if (choice === 0) e.preventDefault()
  })

  win.once('ready-to-show', () => {
    win.maximize()
    win.show()
  })

  // Aucune navigation ni fenêtre externe depuis le renderer.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== win.webContents.getURL()) e.preventDefault()
  })

  if (process.env['ELECTRON_RENDERER_URL']) void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
  return win
}

ipcMain.handle(IPC.openSvgFiles, async (event): Promise<OpenedFile[]> => {
  const win = BrowserWindow.fromWebContents(event.sender)
  const options = {
    title: 'Importer des fichiers SVG',
    properties: ['openFile', 'multiSelections'] as Array<'openFile' | 'multiSelections'>,
    filters: [{ name: 'Fichiers SVG', extensions: ['svg'] }]
  }
  const res = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
  if (res.canceled) return []
  const out: OpenedFile[] = []
  for (const path of res.filePaths) {
    const info = await stat(path)
    if (info.size > MAX_SVG_BYTES) continue
    out.push({ name: basename(path), content: await readFile(path, 'utf-8') })
  }
  return out
})

let database: DatabaseService | undefined
let laser: LaserService | undefined

void app.whenReady().then(() => {
  try {
    database = new DatabaseService(join(app.getPath('userData'), 'laser-studio.sqlite'))
    registerMaterialsIpc(database, new MaterialService(database))
    registerProjectsIpc(new ProjectService(database), new RecoveryStore(join(app.getPath('userData'), 'recovery.json')), projectState)
  } catch (e) {
    dialog.showErrorBox('Laser Studio', "Impossible d'ouvrir la base de données : " + (e instanceof Error ? e.message : String(e)))
    app.quit()
    return
  }
  // L'émulateur GRBL n'existe que si on l'active explicitement (développement) ; l'interface le signale toujours.
  laser = new LaserService(new SerialService(process.env['LASERSTUDIO_SIM'] === '1'))
  registerLaserIpc(laser)
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', () => {
  void laser?.disconnect().catch(() => undefined)
  database?.close()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
