import { USER_ERR } from '@shared/api'
import type { MaterialsApi } from '@shared/materials'
import { useStore } from '@/store'

/** Appelle l'API matériaux ; les erreurs sont converties en notification lisible et renvoient undefined. */
export async function call<K extends keyof MaterialsApi>(method: K, ...args: Parameters<MaterialsApi[K]>): Promise<Awaited<ReturnType<MaterialsApi[K]>> | undefined> {
  const api = window.atelier?.materials
  if (!api) {
    useStore.getState().notify('error', "La base de matériaux n'est disponible que dans l'application Atelier Laser (Electron).")
    return undefined
  }
  try {
    return (await (api[method] as (...a: unknown[]) => Promise<unknown>)(...args)) as Awaited<ReturnType<MaterialsApi[K]>>
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    const i = msg.indexOf(USER_ERR)
    useStore.getState().notify('error', i >= 0 ? msg.slice(i + USER_ERR.length) : 'Erreur inattendue.')
    return undefined
  }
}
