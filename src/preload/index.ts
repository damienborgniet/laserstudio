import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type AtelierApi } from '../shared/api'

const api: AtelierApi = {
  openSvgFiles: () => ipcRenderer.invoke(IPC.openSvgFiles)
}

contextBridge.exposeInMainWorld('atelier', api)
