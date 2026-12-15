import type { Category } from '../../shared/materials'

/**
 * Catalogue de départ : uniquement des noms et des catégories.
 * Aucun réglage de puissance/vitesse n'est fourni : ils doivent être saisis ou importés par l'utilisateur
 * puis validés sur une chute. Le PVC et tout matériau chloré sont volontairement absents.
 */
export const SEED: Array<{ name: string; category: Category; notes?: string }> = [
  { name: 'Tilleul', category: 'Bois' },
  { name: 'Bouleau', category: 'Bois' },
  { name: 'Peuplier', category: 'Bois' },
  { name: 'Contreplaqué standard', category: 'Bois', notes: 'Les colles du contreplaqué varient : tester sur une chute.' },
  { name: 'Contreplaqué bouleau', category: 'Bois' },
  { name: 'MDF', category: 'Bois', notes: 'Fumées abondantes : bonne ventilation obligatoire.' },
  { name: 'Bois massif', category: 'Bois' },
  { name: 'Chêne', category: 'Bois' },
  { name: 'Balsa', category: 'Bois' },
  { name: 'PMMA transparent', category: 'Plastiques', notes: 'Un laser diode traverse souvent le PMMA transparent sans l’entamer : à tester.' },
  { name: 'PMMA noir', category: 'Plastiques' },
  { name: 'PMMA coloré', category: 'Plastiques' },
  { name: 'Plexiglas', category: 'Plastiques' },
  { name: 'Carton', category: 'Autres', notes: 'Inflammable : surveillance constante.' },
  { name: 'Papier', category: 'Autres', notes: 'Inflammable : surveillance constante.' },
  { name: 'Cuir', category: 'Autres', notes: 'Cuir tanné végétal uniquement. Éviter le cuir tanné au chrome et les simili-cuirs (souvent en PVC).' },
  { name: 'Liège', category: 'Autres' },
  { name: 'Tissus', category: 'Autres', notes: 'Fibres naturelles uniquement ; éviter les enductions plastiques.' }
]
