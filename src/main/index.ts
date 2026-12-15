import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { readFile, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { IPC, type OpenedFile } from '../shared/api'
import { DatabaseService } from './services/DatabaseService'
import { MaterialService } from './services/MaterialService'
import { registerMaterialsIpc } from './materialsIpc'

const MAX_SVG_BYTES = 20 * 1024 * 1024

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#15191F',
    title: 'Atelier Laser',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  })

  win.once('ready-to-show', () => win.show())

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

void app.whenReady().then(() => {
  try {
    database = new DatabaseService(join(app.getPath('userData'), 'atelier-laser.sqlite'))
    registerMaterialsIpc(database, new MaterialService(database))
  } catch (e) {
    dialog.showErrorBox('Atelier Laser', "Impossible d'ouvrir la base de données : " + (e instanceof Error ? e.message : String(e)))
    app.quit()
    return
  }
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', () => database?.close())

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
