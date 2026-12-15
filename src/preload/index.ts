import { contextBridge, ipcRenderer } from 'electron'
import { IPC, LASER_METHODS, MATERIAL_METHODS, PROJECT_METHODS, type AtelierApi } from '../shared/api'
import type { LaserApi, LaserSnapshot } from '../shared/laser'
import type { ProjectsApi } from '../shared/projects'
import { CAMERA_METHODS, type CameraApi } from '../shared/camera'
import type { MaterialsApi } from '../shared/materials'

const materials = Object.fromEntries(
  MATERIAL_METHODS.map((m) => [m, (...args: unknown[]) => ipcRenderer.invoke(IPC.materials, m, args)])
) as unknown as MaterialsApi

const projects = Object.fromEntries(
  PROJECT_METHODS.map((m) => [m, (...args: unknown[]) => ipcRenderer.invoke(IPC.projects, m, args)])
) as unknown as ProjectsApi

const camera = Object.fromEntries(CAMERA_METHODS.map((m) => [m, (...args: unknown[]) => ipcRenderer.invoke(IPC.camera, m, args)])) as unknown as CameraApi

const laserInvoke = Object.fromEntries(
  LASER_METHODS.map((m) => [m, (...args: unknown[]) => ipcRenderer.invoke(IPC.laser, m, args)])
) as Omit<LaserApi, 'onSnapshot'>

const laser: LaserApi = {
  ...laserInvoke,
  onSnapshot: (cb) => {
    const h = (_e: unknown, s: LaserSnapshot): void => cb(s)
    ipcRenderer.on(IPC.laserSnapshot, h)
    return () => ipcRenderer.removeListener(IPC.laserSnapshot, h)
  }
}

const api: AtelierApi = {
  openSvgFiles: () => ipcRenderer.invoke(IPC.openSvgFiles),
  materials,
  projects,
  camera,
  laser
}

contextBridge.exposeInMainWorld('atelier', api)
