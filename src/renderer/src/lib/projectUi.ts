import { create } from 'zustand'
import { hasUnsaved } from './projects'

interface ProjectUi {
  saveAsOpen: boolean
  /** Action en attente de confirmation parce que des modifications ne sont pas enregistrées. */
  pending: (() => void) | null
  openSaveAs: (open: boolean) => void
  setPending: (fn: (() => void) | null) => void
}
export const useProjectUi = create<ProjectUi>((set) => ({
  saveAsOpen: false,
  pending: null,
  openSaveAs: (saveAsOpen) => set({ saveAsOpen }),
  setPending: (pending) => set({ pending })
}))

/** Exécute l'action tout de suite, ou après confirmation si le travail courant n'est pas enregistré. */
export function guardUnsaved(action: () => void): void {
  if (hasUnsaved()) useProjectUi.getState().setPending(action)
  else action()
}
