import type { DatabaseSync } from 'node:sqlite'
import type { Category } from '../../shared/materials'

/**
 * Réglages recommandés par le fabricant pour la Creality Falcon2 22W.
 * Source : Creality Wiki, « Falcon2 22W — Recommended Parameters ». Valeurs recopiées telles quelles ;
 * rien n'est déduit ni extrapolé. Triplet = [puissance %, vitesse mm/min, passes].
 */
export const CREALITY_22W_URL = 'https://wiki.creality.com/en/laser-engraver/falcon2/22W-recommended-parameters'

type Triple = [number, number, number]
interface Entry { material: string; category: Category; mm: number; name: string; engrave?: Triple; cut?: Triple }

const E = (material: string, category: Category, mm: number, name: string, engrave?: Triple, cut?: Triple): Entry => ({ material, category, mm, name, engrave, cut })

export const CREALITY_22W: Entry[] = [
  // Bois (tilleul = basswood)
  E('Tilleul', 'Bois', 2, 'Tilleul', [40, 6000, 1], [100, 700, 1]),
  E('Tilleul', 'Bois', 3, 'Tilleul', undefined, [100, 550, 1]),
  E('Tilleul', 'Bois', 5, 'Tilleul', undefined, [100, 400, 1]),
  E('Tilleul', 'Bois', 8, 'Tilleul', undefined, [100, 240, 1]),
  E('Tilleul', 'Bois', 10, 'Tilleul', undefined, [100, 120, 1]),
  E('Contreplaqué noyer', 'Bois', 3, 'Contreplaqué noyer', [35, 6000, 1], [100, 450, 1]),
  E('Contreplaqué noyer', 'Bois', 5, 'Contreplaqué noyer', undefined, [100, 350, 1]),
  E('Contreplaqué palissandre', 'Bois', 3, 'Contreplaqué palissandre', [35, 6000, 1], [100, 450, 1]),
  E('Contreplaqué palissandre', 'Bois', 5, 'Contreplaqué palissandre', undefined, [100, 350, 1]),
  E('Bambou', 'Bois', 3, 'Bambou', [40, 6000, 1], [100, 450, 1]),
  // Acryliques noirs
  E('PMMA noir', 'Plastiques', 3, 'Noir opaque brillant', [50, 4000, 1]),
  E('PMMA noir', 'Plastiques', 3, 'Noir dépoli', [40, 3000, 1], [55, 180, 1]),
  E('PMMA noir', 'Plastiques', 4.6, 'Acrylique noir', undefined, [100, 120, 1]),
  E('PMMA noir', 'Plastiques', 7.6, 'Acrylique noir', undefined, [100, 120, 2]),
  // Acryliques colorés (3 mm)
  E('PMMA coloré', 'Plastiques', 3, 'Violet opaque brillant', [50, 6000, 1], [55, 120, 2]),
  E('PMMA coloré', 'Plastiques', 3, 'Rouge opaque brillant', [50, 6000, 1], [55, 120, 1]),
  E('PMMA coloré', 'Plastiques', 3, 'Orange opaque brillant', [50, 6000, 1], [55, 120, 2]),
  E('PMMA coloré', 'Plastiques', 3, 'Vert opaque brillant', [50, 6000, 1], [55, 120, 3]),
  E('PMMA coloré', 'Plastiques', 3, 'Rouge transparent', [20, 3000, 1], [55, 120, 3]),
  E('PMMA coloré', 'Plastiques', 3, 'Jaune transparent', [20, 3000, 1], [55, 120, 2]),
  E('PMMA coloré', 'Plastiques', 3, 'Vert transparent', [20, 3000, 1], [55, 120, 3]),
  E('PMMA coloré', 'Plastiques', 3, 'Orange dépoli', [60, 1200, 1], [55, 120, 3]),
  E('PMMA coloré', 'Plastiques', 3, 'Vert dépoli', [60, 1200, 1], [55, 120, 3]),
  E('PMMA coloré', 'Plastiques', 3, 'Violet dépoli', [60, 1000, 1], [55, 120, 3]),
  // Autres
  E('Cuir', 'Autres', 0.65, 'Cuir brun', [18, 6000, 1], [100, 2000, 1]),
  E('Papier', 'Autres', 0.15, 'Papier kraft', [18, 6000, 1]),
  E('Papier', 'Autres', 0.2, 'Papier kraft', undefined, [80, 4000, 1]),
  E('Carton', 'Autres', 0.2, 'Carton rouge', [15, 6000, 1], [50, 4000, 1]),
  E('Tissus', 'Autres', 0.8, 'Feutre rouge', [13, 6000, 1], [55, 4000, 1])
]

const NOTES =
  `Valeurs du fabricant (Creality Falcon2 22W), indicatives : tester sur une chute avant utilisation. ` +
  `Le fabricant ne précise ni l'air assist, ni l'intervalle de gravure, ni le mode de gravure : ces champs ne sont pas des valeurs Creality. ` +
  `Source : ${CREALITY_22W_URL}`

/** Migration : ajoute les profils fabricant. Les matériaux absents sont créés, les existants sont complétés. */
export function seedCreality22W(db: DatabaseSync): void {
  const findMat = db.prepare('SELECT id FROM materials WHERE name = ? AND category = ?')
  const insMat = db.prepare('INSERT INTO materials (name, category, builtin) VALUES (?, ?, 0)')
  const findTh = db.prepare('SELECT id FROM material_thicknesses WHERE material_id = ? AND thickness_mm = ?')
  const insTh = db.prepare('INSERT INTO material_thicknesses (material_id, thickness_mm) VALUES (?, ?)')
  const insProf = db.prepare("INSERT INTO material_profiles (thickness_id, name, source, notes) VALUES (?, ?, 'manufacturer', ?)")
  const insEng = db.prepare('INSERT INTO engraving_settings (profile_id, power, speed, passes, line_interval, mode) VALUES (?, ?, ?, ?, 0.1, ?)')
  const insCut = db.prepare('INSERT INTO cutting_settings (profile_id, power, speed, passes, air_assist) VALUES (?, ?, ?, ?, 0)')

  for (const e of CREALITY_22W) {
    const matId = (findMat.get(e.material, e.category) as { id: number } | undefined)?.id ?? Number(insMat.run(e.material, e.category).lastInsertRowid)
    const thId = (findTh.get(matId, e.mm) as { id: number } | undefined)?.id ?? Number(insTh.run(matId, e.mm).lastInsertRowid)
    const profId = Number(insProf.run(thId, `Creality 22W — ${e.name}`, NOTES).lastInsertRowid)
    const [ep, es, epa] = e.engrave ?? [0, 0, 1]
    const [cp, cs, cpa] = e.cut ?? [0, 0, 1]
    insEng.run(profId, ep, es, epa, 'fill')
    insCut.run(profId, cp, cs, cpa)
  }
}
