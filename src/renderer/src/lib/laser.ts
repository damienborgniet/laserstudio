import { create } from 'zustand'
import { USER_ERR } from '@shared/api'
import type { LaserSnapshot, PortInfo } from '@shared/laser'
import { useStore } from '@/store'

interface LaserUi {
  snap: LaserSnapshot | null
  ports: PortInfo[]
  selected: string
  busy: boolean
  refresh: () => Promise<void>
  select: (path: string) => void
  connect: () => Promise<void>
  disconnect: () => Promise<void>
}

/** Appelle l'API laser ; une erreur devient un message lisible (renvoyé et affiché), jamais une exception brute. */
export async function laserRun<T>(fn: () => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; message: string }> {
  try {
    return { ok: true, value: await fn() }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    const i = msg.indexOf(USER_ERR)
    return { ok: false, message: i >= 0 ? msg.slice(i + USER_ERR.length) : 'Erreur inattendue.' }
  }
}

export const useLaser = create<LaserUi>((set, get) => ({
  snap: null,
  ports: [],
  selected: '',
  busy: false,
  select: (selected) => set({ selected }),
  refresh: async () => {
    const api = window.atelier?.laser
    if (!api) return
    const r = await laserRun(() => api.listPorts())
    if (!r.ok) return useStore.getState().notify('error', r.message)
    const sel = r.value.some((p) => p.path === get().selected) ? get().selected : r.value.find((p) => p.simulated)?.path ?? r.value[0]?.path ?? ''
    set({ ports: r.value, selected: sel })
  },
  connect: async () => {
    const api = window.atelier?.laser
    const { selected } = get()
    if (!api || !selected) return
    set({ busy: true })
    const r = await laserRun(() => api.connect(selected))
    set({ busy: false })
    if (!r.ok) useStore.getState().notify('error', r.message)
  },
  disconnect: async () => {
    const api = window.atelier?.laser
    if (!api) return
    set({ busy: true })
    const r = await laserRun(() => api.disconnect())
    set({ busy: false })
    if (!r.ok) useStore.getState().notify('error', r.message)
  }
}))

let started = false
/** Abonnement à l'état de la machine (une seule fois). Hors Electron, l'état reste « déconnectée ». */
export function startLaserTracking(): void {
  const api = window.atelier?.laser
  if (started || !api) return
  started = true
  void api.snapshot().then((snap) => useLaser.setState({ snap })).catch(() => undefined)
  api.onSnapshot((snap) => {
    const prev = useLaser.getState().snap
    useLaser.setState({ snap })
    // Une perte de liaison ou une alarme mérite une notification, pas seulement un changement de couleur.
    if (snap.lastError && snap.lastError !== prev?.lastError && snap.connection !== 'connecting') useStore.getState().notify('error', snap.lastError)
    // Issue d'un travail (l'erreur éventuelle est déjà notifiée ci-dessus).
    if (snap.job?.ended && !prev?.job?.ended) {
      if (snap.job.ended === 'done') useStore.getState().notify('success', 'Découpe terminée. Attendez l\'arrêt complet de la machine avant de toucher à la pièce.')
      else if (snap.job.ended === 'stopped') useStore.getState().notify('info', 'Découpe arrêtée.')
    }
  })
  void useLaser.getState().refresh()
}

/** Appelle une commande machine : l'erreur éventuelle devient une notification lisible. Renvoie vrai si la commande a réussi. */
export async function laserDo(fn: (api: NonNullable<typeof window.atelier>['laser']) => Promise<void>): Promise<boolean> {
  const api = window.atelier?.laser
  if (!api) return false
  const r = await laserRun(() => fn(api))
  if (!r.ok) useStore.getState().notify('error', r.message)
  return r.ok
}
