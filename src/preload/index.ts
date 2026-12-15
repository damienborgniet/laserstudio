import { contextBridge, ipcRenderer } from 'electron'
import { IPC, MATERIAL_METHODS, type AtelierApi } from '../shared/api'
import type { MaterialsApi } from '../shared/materials'

const materials = Object.fromEntries(
  MATERIAL_METHODS.map((m) => [m, (...args: unknown[]) => ipcRenderer.invoke(IPC.materials, m, args)])
) as unknown as MaterialsApi

const api: AtelierApi = {
  openSvgFiles: () => ipcRenderer.invoke(IPC.openSvgFiles),
  materials
}

contextBridge.exposeInMainWorld('atelier', api)
