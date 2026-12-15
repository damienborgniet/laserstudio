/** Types partagés de la bibliothèque de matériaux (phase 3). */
export type Category = 'Bois' | 'Plastiques' | 'Autres'
export const CATEGORIES: Category[] = ['Bois', 'Plastiques', 'Autres']
export type Source = 'personal' | 'manufacturer' | 'community'
export const SOURCE_LABEL: Record<Source, string> = { personal: 'Essai personnel', manufacturer: 'Valeur fabricant', community: 'Valeur communautaire' }
export type EngraveMode = 'fill' | 'line' | 'image'
export const ENGRAVE_MODE_LABEL: Record<EngraveMode, string> = { fill: 'Remplissage', line: 'Ligne', image: 'Image (trame)' }

export interface EngravingSettings { power: number; speed: number; passes: number; lineInterval: number; mode: EngraveMode }
export interface CuttingSettings { power: number; speed: number; passes: number; airAssist: boolean }

export interface Profile {
  id: number
  name: string
  source: Source
  notes: string
  favorite: boolean
  engraving: EngravingSettings
  cutting: CuttingSettings
}
export interface Thickness { id: number; mm: number; profiles: Profile[] }
export interface Material {
  id: number
  name: string
  category: Category
  manufacturer: string
  notes: string
  builtin: boolean
  favorite: boolean
  thicknesses: Thickness[]
}

export type ProfileInput = Omit<Profile, 'id' | 'favorite'>
export interface MaterialInput { name: string; category: Category; manufacturer: string; notes: string }

/** Matériaux dangereux à découper au laser (chlore → gaz toxiques et corrosifs). */
export const FORBIDDEN_RE = /pvc|vinyl|polychlor|chlor|simili|skai|similicuir/i
export const FORBIDDEN_MSG = "Ce matériau contient ou peut contenir du chlore (PVC, vinyle, simili-cuir…). Sa découpe laser libère des gaz toxiques et corrosifs : il ne peut pas être ajouté."

export const emptyProfile = (): ProfileInput => ({
  name: 'Nouveau profil',
  source: 'personal',
  notes: '',
  engraving: { power: 0, speed: 0, passes: 1, lineInterval: 0.1, mode: 'fill' },
  cutting: { power: 0, speed: 0, passes: 1, airAssist: false }
})

/** Un réglage à 0 % ou 0 mm/min n'a pas encore été renseigné par l'utilisateur. */
export const isEngravingSet = (e: EngravingSettings): boolean => e.power > 0 && e.speed > 0
export const isCuttingSet = (c: CuttingSettings): boolean => c.power > 0 && c.speed > 0

export interface ExportFile {
  format: 'atelierlaser-materials'
  version: 1
  materials: Array<MaterialInput & { thicknesses: Array<{ mm: number; profiles: ProfileInput[] }> }>
}

/** Méthodes exposées au renderer (liste blanche côté main). */
export interface MaterialsApi {
  list(): Promise<Material[]>
  createMaterial(m: MaterialInput): Promise<number>
  updateMaterial(id: number, m: MaterialInput): Promise<void>
  deleteMaterial(id: number): Promise<void>
  duplicateMaterial(id: number): Promise<number>
  toggleMaterialFavorite(id: number): Promise<void>
  addThickness(materialId: number, mm: number): Promise<number>
  deleteThickness(id: number): Promise<void>
  createProfile(thicknessId: number, p: ProfileInput): Promise<number>
  updateProfile(id: number, p: ProfileInput): Promise<void>
  deleteProfile(id: number): Promise<void>
  duplicateProfile(id: number): Promise<number>
  toggleProfileFavorite(id: number): Promise<void>
  exportProfiles(): Promise<{ saved: boolean; count: number }>
  importProfiles(): Promise<{ imported: boolean; materials: number; profiles: number; errors: string[] }>
  backup(): Promise<{ path: string } | null>
}
