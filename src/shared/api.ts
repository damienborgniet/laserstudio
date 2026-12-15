/** Contrat IPC entre le renderer et le process principal (exposé par le preload). */
import type { MaterialsApi } from './materials'
import type { ProjectsApi } from './projects'

export interface OpenedFile {
  name: string
  content: string
}

export interface AtelierApi {
  /** Ouvre le sélecteur de fichiers natif et renvoie le contenu texte des SVG choisis. */
  openSvgFiles(): Promise<OpenedFile[]>
  materials: MaterialsApi
  projects: ProjectsApi
}

export const IPC = {
  openSvgFiles: 'files:open-svg',
  materials: 'materials:invoke',
  projects: 'projects:invoke'
} as const

/** Méthodes de MaterialsApi autorisées via IPC (liste blanche). */
export const MATERIAL_METHODS = [
  'list', 'createMaterial', 'updateMaterial', 'deleteMaterial', 'duplicateMaterial', 'toggleMaterialFavorite',
  'addThickness', 'deleteThickness', 'createProfile', 'updateProfile', 'deleteProfile', 'duplicateProfile',
  'toggleProfileFavorite', 'exportProfiles', 'importProfiles', 'backup'
] as const

/** Méthodes de ProjectsApi autorisées via IPC (liste blanche). */
export const PROJECT_METHODS = [
  'list', 'open', 'save', 'rename', 'duplicate', 'remove', 'toggleFavorite', 'exportProject', 'importProject',
  'writeRecovery', 'readRecovery', 'clearRecovery', 'setDirty', 'listTemplates', 'saveTemplate', 'renameTemplate', 'deleteTemplate'
] as const

/** Préfixe des messages d'erreur destinés à l'utilisateur. */
export const USER_ERR = 'ATELIER_ERR:'
