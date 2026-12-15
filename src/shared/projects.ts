/**
 * Projets Laser Studio (phase 5).
 *
 * Un projet est un document autonome : tout ce qu'il faut pour le rouvrir (SVG, positions, plaque, profil de
 * matériau au moment de la sauvegarde) est dans le fichier, sans dépendre de la base locale.
 * Conçu pour une synchronisation ultérieure (SFTP/FTPS) : identifiant universel stable (uuid), numéro de
 * révision, date de modification UTC, empreinte du contenu et pierres tombales de suppression.
 */
import type { Profile } from './materials'
import type { ImageAsset } from './image'

export const PROJECT_FORMAT = 'laserstudio-project'
export const PROJECT_EXT = 'laserstudio'

/** Profil de matériau choisi (copie des réglages au moment du choix). */
export interface ActiveProfile {
  materialName: string
  thicknessMm: number
  profile: Profile
}

export interface ProjectElementDoc {
  id: string
  name: string
  markup: string
  viewBox: { x: number; y: number; w: number; h: number }
  x: number
  y: number
  w: number
  h: number
  rotation: number
  /** Découper le contour (défaut) ou graver (remplissage des formes fermées, lignes pour les tracés ouverts). */
  operation: 'cut' | 'engrave'
  visible: boolean
  /** Photo à graver en trame (le markup n'est alors qu'un cadre de remplacement). */
  image?: ImageAsset
}

export interface ProjectDoc {
  format: typeof PROJECT_FORMAT
  version: 1
  uuid: string
  name: string
  createdAt: string
  modifiedAt: string
  /** Incrémenté à chaque sauvegarde ; sert à détecter une modification concurrente. */
  revision: number
  sheet: { width: number; height: number; margin: number; spacing: number }
  machine: { width: number; height: number }
  material: ActiveProfile | null
  elements: ProjectElementDoc[]
}

export interface ProjectSummary {
  id: number
  uuid: string
  name: string
  createdAt: string
  modifiedAt: string
  revision: number
  elementCount: number
  materialName: string | null
  thicknessMm: number | null
  profileName: string | null
  sheet: { width: number; height: number }
  engraving: { power: number; speed: number; passes: number } | null
  cutting: { power: number; speed: number; passes: number; airAssist: boolean } | null
  /** Image SVG (texte) de la miniature. */
  thumbnail: string | null
  favorite: boolean
}

export interface SaveResult {
  id: number
  uuid: string
  revision: number
  modifiedAt: string
}

/** Copie de récupération écrite régulièrement pendant le travail (jamais à la place du projet enregistré). */
export interface RecoveryFile {
  savedAt: string
  projectId: number | null
  doc: ProjectDoc
}

export interface SvgTemplate {
  id: number
  uuid: string
  name: string
  markup: string
  viewBox: { x: number; y: number; w: number; h: number }
  widthMm: number
  heightMm: number
  createdAt: string
}
export type SvgTemplateInput = Pick<SvgTemplate, 'name' | 'markup' | 'viewBox' | 'widthMm' | 'heightMm'>

/** Entrée de l'état de synchronisation : ce qu'un fournisseur distant doit comparer. */
export interface SyncEntry {
  kind: 'project' | 'template'
  uuid: string
  revision: number
  modifiedAt: string
  hash: string
  deleted: boolean
}

export interface ProjectsApi {
  list(): Promise<ProjectSummary[]>
  open(id: number): Promise<ProjectDoc & { id: number }>
  /** id = null : création. Sinon mise à jour (refusée si la révision stockée a changé). */
  save(doc: ProjectDoc, id: number | null): Promise<SaveResult>
  rename(id: number, name: string): Promise<void>
  duplicate(id: number): Promise<number>
  remove(id: number): Promise<void>
  toggleFavorite(id: number): Promise<void>
  exportProject(id: number): Promise<{ saved: boolean }>
  importProject(): Promise<{ imported: boolean; id?: number; name?: string }>
  writeRecovery(r: RecoveryFile): Promise<void>
  readRecovery(): Promise<RecoveryFile | null>
  clearRecovery(): Promise<void>
  /** Informe le process principal qu'il y a des modifications non enregistrées (confirmation à la fermeture). */
  setDirty(dirty: boolean): Promise<void>
  listTemplates(): Promise<SvgTemplate[]>
  saveTemplate(t: SvgTemplateInput): Promise<number>
  renameTemplate(id: number, name: string): Promise<void>
  deleteTemplate(id: number): Promise<void>
}
