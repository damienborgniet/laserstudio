import { contextBridge, ipcRenderer } from 'electron'
import { IPC, MATERIAL_METHODS, PROJECT_METHODS, type AtelierApi } from '../shared/api'
import type { ProjectsApi } from '../shared/projects'
import type { MaterialsApi } from '../shared/materials'

const materials = Object.fromEntries(
  MATERIAL_METHODS.map((m) => [m, (...args: unknown[]) => ipcRenderer.invoke(IPC.materials, m, args)])
) as unknown as MaterialsApi

const projects = Object.fromEntries(
  PROJECT_METHODS.map((m) => [m, (...args: unknown[]) => ipcRenderer.invoke(IPC.projects, m, args)])
) as unknown as ProjectsApi

const api: AtelierApi = {
  openSvgFiles: () => ipcRenderer.invoke(IPC.openSvgFiles),
  materials,
  projects
}

contextBridge.exposeInMainWorld('atelier', api)
