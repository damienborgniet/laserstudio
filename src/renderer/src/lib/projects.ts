import { USER_ERR } from '@shared/api'
import { PROJECT_FORMAT, type ProjectDoc, type ProjectsApi } from '@shared/projects'
import { useStore } from '@/store'
import { sanitizeMarkup } from './svg'

/** Appelle l'API projets ; les erreurs deviennent une notification lisible et renvoient undefined. */
async function run<K extends keyof ProjectsApi>(method: K, args: Parameters<ProjectsApi[K]>): Promise<{ ok: boolean; value?: Awaited<ReturnType<ProjectsApi[K]>> }> {
  const api = window.atelier?.projects
  if (!api) {
    useStore.getState().notify('error', "Les projets ne sont disponibles que dans l'application Laser Studio (Electron).")
    return { ok: false }
  }
  try {
    return { ok: true, value: (await (api[method] as (...a: unknown[]) => Promise<unknown>)(...args)) as Awaited<ReturnType<ProjectsApi[K]>> }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    const i = msg.indexOf(USER_ERR)
    useStore.getState().notify('error', i >= 0 ? msg.slice(i + USER_ERR.length) : 'Erreur inattendue.')
    return { ok: false }
  }
}

/** Appelle l'API projets ; une erreur devient une notification lisible et renvoie undefined. */
export async function pcall<K extends keyof ProjectsApi>(method: K, ...args: Parameters<ProjectsApi[K]>): Promise<Awaited<ReturnType<ProjectsApi[K]>> | undefined> {
  return (await run(method, args)).value
}

/** Comme pcall, pour les actions sans valeur de retour : renvoie true si elles ont réussi. */
export async function pdo<K extends keyof ProjectsApi>(method: K, ...args: Parameters<ProjectsApi[K]>): Promise<boolean> {
  return (await run(method, args)).ok
}

/** Document complet à partir de l'état courant. */
export function currentDoc(): ProjectDoc {
  const s = useStore.getState()
  return {
    format: PROJECT_FORMAT, version: 1,
    uuid: s.project.uuid, name: s.project.name, createdAt: s.project.createdAt, modifiedAt: new Date().toISOString(), revision: s.project.revision,
    sheet: s.sheet, machine: s.machine, material: s.activeProfile,
    elements: s.elements.map(({ id, name, markup, viewBox, x, y, w, h, rotation, operation, visible, image }) => ({ id, name, markup, viewBox, x, y, w, h, rotation, operation, visible, ...(image ? { image } : {}) }))
  }
}

/** Enregistre le projet courant (création au premier enregistrement). Renvoie true si réussi. */
export async function saveProject(): Promise<boolean> {
  const s = useStore.getState()
  const r = await pcall('save', currentDoc(), s.project.id)
  if (!r) return false
  useStore.getState().setProject({ id: r.id, revision: r.revision, dirty: false, savedAt: r.modifiedAt })
  void pcall('clearRecovery')
  void pcall('setDirty', false)
  useStore.getState().notify('success', `« ${s.project.name} » enregistré.`)
  return true
}

/** Enregistre une copie sous un autre nom ; le travail courant devient cette copie. */
export async function saveProjectAs(name: string): Promise<boolean> {
  const doc = { ...currentDoc(), uuid: crypto.randomUUID(), name: name.trim() || 'Sans titre', createdAt: new Date().toISOString(), revision: 0 }
  const r = await pcall('save', doc, null)
  if (!r) return false
  useStore.getState().setProject({ id: r.id, uuid: r.uuid, name: doc.name, createdAt: doc.createdAt, revision: r.revision, dirty: false, savedAt: r.modifiedAt })
  void pcall('clearRecovery')
  void pcall('setDirty', false)
  useStore.getState().notify('success', `« ${doc.name} » enregistré.`)
  return true
}

/** Les SVG d'un fichier de projet sont re-nettoyés à l'ouverture, même s'ils ont déjà été validés à l'écriture. */
function cleanDoc(doc: ProjectDoc): ProjectDoc {
  return { ...doc, elements: doc.elements.map((e) => ({ ...e, markup: sanitizeMarkup(e.markup) })) }
}

export const hasUnsaved = (): boolean => useStore.getState().project.dirty

export async function openProject(id: number): Promise<boolean> {
  const doc = await pcall('open', id)
  if (!doc) return false
  useStore.getState().loadDoc(cleanDoc(doc), id)
  void pcall('setDirty', false)
  useStore.getState().setScreen('prepare')
  return true
}

export function newProject(): void {
  useStore.getState().loadDoc(null)
  void pcall('clearRecovery')
  void pcall('setDirty', false)
}

/** Restaure la copie de récupération comme travail non enregistré. */
export function restoreRecovery(r: { projectId: number | null; doc: ProjectDoc }): void {
  useStore.getState().loadDoc(cleanDoc(r.doc), r.projectId, true)
  void pcall('setDirty', true)
}

let started = false
let timer: ReturnType<typeof setTimeout> | undefined

/** Copie de récupération différée (2 s après la dernière modification). */
function scheduleRecovery(): void {
  clearTimeout(timer)
  timer = setTimeout(() => {
    const st = useStore.getState()
    if (st.project.dirty) void window.atelier?.projects.writeRecovery({ savedAt: '', projectId: st.project.id, doc: currentDoc() }).catch(() => undefined)
  }, 2000)
}

/** Suivi des modifications (dirty) et copie de récupération automatique. À appeler une fois. */
export function startProjectTracking(): void {
  if (started) return
  started = true
  useStore.subscribe((s, prev) => {
    if (s.project !== prev.project) {
      if (s.project.dirty !== prev.project.dirty) void window.atelier?.projects.setDirty(s.project.dirty).catch(() => undefined)
      // Renommage : modification du projet, sans toucher au contenu.
      if (s.project.name !== prev.project.name && s.project.uuid === prev.project.uuid) {
        if (!s.project.dirty) s.setProject({ dirty: true })
        scheduleRecovery()
      }
      return // loadDoc / setProject remplacent `project` : ce n'est pas une modification du contenu
    }
    if (s.elements === prev.elements && s.sheet === prev.sheet && s.machine === prev.machine && s.activeProfile === prev.activeProfile) return
    if (!s.project.dirty) s.setProject({ dirty: true })
    scheduleRecovery()
  })
}
