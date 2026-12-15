import type { CuttingSettings, EngravingSettings, Profile } from '@shared/materials'

export { isCuttingSet, isEngravingSet } from '@shared/materials'
export type { CuttingSettings, EngravingSettings }

/** Ce dont le générateur a besoin d'un profil de matériau choisi. */
export interface ActiveProfileLike {
  materialName: string
  thicknessMm: number
  profile: Pick<Profile, 'name' | 'engraving' | 'cutting'>
}
