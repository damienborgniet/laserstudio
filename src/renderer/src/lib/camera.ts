import { create } from 'zustand'
import { USER_ERR } from '@shared/api'
import type { Calibration } from '@shared/calibration'
import { DEFAULT_CAMERA_SETTINGS, type CalibrationInput } from '@shared/camera'
import { useStore } from '@/store'

export const RESOLUTIONS: Array<[string, number, number]> = [['640 × 480', 640, 480], ['1280 × 720 (HD)', 1280, 720], ['1920 × 1080 (Full HD)', 1920, 1080]]

export interface Cam {
  id: string
  label: string
}

interface CameraState {
  devices: Cam[]
  selectedId: string | null
  width: number
  height: number
  overlay: boolean
  stream: MediaStream | null
  status: 'off' | 'starting' | 'on' | 'error'
  error: string | null
  /** Taille réellement fournie par la caméra (peut différer de la demande). */
  actual: { w: number; h: number } | null
  /** Identifiant de la caméra réellement ouverte (clé de la calibration). */
  activeId: string | null
  calibration: Calibration | null
  loaded: boolean
  load: () => Promise<void>
  refresh: () => Promise<void>
  select: (id: string) => Promise<void>
  setResolution: (w: number, h: number) => Promise<void>
  setOverlay: (v: boolean) => void
  start: () => Promise<void>
  stop: () => void
  saveCalibration: (c: CalibrationInput) => Promise<Calibration | null>
  deleteCalibration: () => Promise<void>
}

const userMessage = (e: unknown): string => {
  const msg = e instanceof Error ? e.message : String(e)
  const i = msg.indexOf(USER_ERR)
  return i >= 0 ? msg.slice(i + USER_ERR.length) : 'Erreur inattendue.'
}

const mediaMessage = (e: unknown): string => {
  const name = (e as { name?: string })?.name
  if (name === 'NotAllowedError' || name === 'SecurityError') return "Accès à la caméra refusé. Autorisez la caméra pour les applications de bureau dans les paramètres de confidentialité de Windows (Caméra), puis réessayez."
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'Aucune caméra correspondante détectée. Branchez la caméra USB puis actualisez la liste.'
  if (name === 'NotReadableError' || name === 'AbortError') return 'La caméra est utilisée par une autre application ou ne répond pas. Fermez-la dans l’autre logiciel puis réessayez.'
  return `Impossible d’ouvrir la caméra (${(e as Error)?.message ?? 'erreur inconnue'}).`
}

async function listCams(): Promise<Cam[]> {
  const all = await navigator.mediaDevices.enumerateDevices()
  return all.filter((d) => d.kind === 'videoinput').map((d, i) => ({ id: d.deviceId, label: d.label || `Caméra ${i + 1}` }))
}

export const useCamera = create<CameraState>((set, get) => ({
  devices: [],
  selectedId: DEFAULT_CAMERA_SETTINGS.deviceId,
  width: DEFAULT_CAMERA_SETTINGS.width,
  height: DEFAULT_CAMERA_SETTINGS.height,
  overlay: DEFAULT_CAMERA_SETTINGS.overlay,
  stream: null,
  status: 'off',
  error: null,
  actual: null,
  activeId: null,
  calibration: null,
  loaded: false,

  load: async () => {
    if (get().loaded) return get().refresh()
    try {
      const s = await window.atelier?.camera.getSettings()
      if (s) set({ selectedId: s.deviceId, width: s.width, height: s.height, overlay: s.overlay })
    } catch { /* réglages par défaut */ }
    set({ loaded: true })
    navigator.mediaDevices?.addEventListener('devicechange', () => void get().refresh())
    await get().refresh()
  },

  refresh: async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return set({ error: 'Cet environnement ne permet pas d’utiliser une caméra.', status: 'error' })
    const devices = await listCams()
    const sel = get().selectedId
    set({ devices, selectedId: devices.some((d) => d.id === sel) ? sel : (devices[0]?.id ?? null) })
  },

  select: async (id) => {
    set({ selectedId: id })
    await persist()
    if (get().status === 'on') await get().start()
  },

  setResolution: async (width, height) => {
    set({ width, height })
    await persist()
    if (get().status === 'on') await get().start()
  },

  setOverlay: (overlay) => {
    set({ overlay })
    void persist()
  },

  start: async () => {
    if (!navigator.mediaDevices?.getUserMedia) return set({ status: 'error', error: 'Cet environnement ne permet pas d’utiliser une caméra.' })
    get().stop()
    set({ status: 'starting', error: null })
    const { selectedId, width, height } = get()
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { ...(selectedId ? { deviceId: { exact: selectedId } } : {}), width: { ideal: width }, height: { ideal: height } }
      })
      const track = stream.getVideoTracks()[0]
      const st = track.getSettings()
      track.addEventListener('ended', () => {
        if (get().stream === stream) {
          set({ stream: null, status: 'error', error: 'La caméra a été déconnectée ou s’est arrêtée.', actual: null, activeId: null })
        }
      })
      const devices = await listCams() // les noms ne sont connus qu'après l'autorisation
      const activeId = st.deviceId ?? selectedId ?? null
      set({ stream, status: 'on', devices, selectedId: activeId ?? get().selectedId, actual: st.width && st.height ? { w: st.width, h: st.height } : null, activeId })
      await persist()
      if (activeId) {
        try { set({ calibration: (await window.atelier?.camera.getCalibration(activeId)) ?? null }) } catch { set({ calibration: null }) }
      }
    } catch (e) {
      set({ stream: null, status: 'error', error: mediaMessage(e), actual: null, activeId: null })
    }
  },

  stop: () => {
    get().stream?.getTracks().forEach((t) => t.stop())
    set({ stream: null, status: 'off', actual: null })
  },

  saveCalibration: async (c) => {
    try {
      const cal = (await window.atelier?.camera.saveCalibration(c)) ?? null
      set({ calibration: cal })
      return cal
    } catch (e) {
      useStore.getState().notify('error', userMessage(e))
      return null
    }
  },

  deleteCalibration: async () => {
    const id = get().activeId
    if (!id) return
    try {
      await window.atelier?.camera.deleteCalibration(id)
      set({ calibration: null })
    } catch (e) {
      useStore.getState().notify('error', userMessage(e))
    }
  }
}))

async function persist(): Promise<void> {
  const { selectedId, width, height, overlay } = useCamera.getState()
  try { await window.atelier?.camera.saveSettings({ deviceId: selectedId, width, height, overlay }) } catch { /* sans gravité */ }
}

/** Capture l'image courante d'un élément <video> et propose de l'enregistrer en PNG. */
export async function captureFrame(video: HTMLVideoElement): Promise<void> {
  const notify = useStore.getState().notify
  if (!video.videoWidth) return notify('error', 'Aucune image à capturer : démarrez la caméra.')
  const c = document.createElement('canvas')
  c.width = video.videoWidth
  c.height = video.videoHeight
  c.getContext('2d')!.drawImage(video, 0, 0)
  try {
    const r = await window.atelier?.camera.saveCapture(c.toDataURL('image/png'))
    if (r?.saved) notify('success', 'Capture enregistrée.')
  } catch (e) {
    notify('error', userMessage(e))
  }
}
