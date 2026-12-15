/**
 * Apparence indicative d'un matériau gravé, pour la SIMULATION visuelle uniquement.
 * Ce sont des teintes approximatives, pas des mesures : l'effet réel dépend de la puissance, de la vitesse, de la mise au
 * point et du lot de matériau. Elles ne servent jamais à calculer un réglage.
 */
export type RGB = [number, number, number]

export interface MaterialLook {
  label: string
  /** Couleur de la surface non gravée. */
  base: RGB
  /** Couleur de la surface entièrement gravée. */
  burn: RGB
  /** Veinage léger (bois, contreplaqué). */
  grain: boolean
}

const L = (label: string, base: RGB, burn: RGB, grain = false): MaterialLook => ({ label, base, burn, grain })

const RULES: Array<[RegExp, MaterialLook]> = [
  [/contreplaqu[ée].*bouleau|bouleau/i, L('Bouleau', [224, 196, 152], [78, 44, 20], true)],
  [/tilleul/i, L('Tilleul', [228, 202, 160], [82, 46, 22], true)],
  [/peuplier/i, L('Peuplier', [226, 204, 168], [88, 52, 26], true)],
  [/balsa/i, L('Balsa', [236, 214, 178], [104, 66, 34], true)],
  [/noyer/i, L('Noyer', [142, 102, 72], [30, 18, 10], true)],
  [/palissandre/i, L('Palissandre', [152, 100, 74], [36, 20, 12], true)],
  [/ch[êe]ne/i, L('Chêne', [192, 152, 100], [54, 30, 14], true)],
  [/bambou/i, L('Bambou', [216, 186, 128], [88, 54, 24], true)],
  [/contreplaqu/i, L('Contreplaqué', [206, 166, 116], [62, 34, 16], true)],
  [/mdf/i, L('MDF', [174, 134, 94], [40, 24, 12])],
  [/pmma.*noir|noir/i, L('Acrylique noir', [26, 28, 32], [198, 202, 208])],
  [/color|rouge|bleu|vert|jaune|orange|rose/i, L('Acrylique coloré', [206, 72, 72], [250, 214, 206])],
  [/transparent|incolore|plexiglas|pmma|acryl/i, L('Acrylique transparent', [150, 178, 198], [238, 245, 250])],
  [/carton/i, L('Carton', [188, 150, 104], [72, 46, 24])],
  [/papier/i, L('Papier', [240, 236, 226], [112, 88, 62])],
  [/cuir/i, L('Cuir', [152, 100, 62], [42, 24, 12])],
  [/li[èe]ge/i, L('Liège', [202, 162, 110], [76, 48, 26])],
  [/tissu|feutre|coton|lin/i, L('Tissu', [190, 178, 162], [94, 80, 64])],
  [/bois/i, L('Bois', [202, 162, 112], [58, 32, 16], true)]
]

const DEFAULT_LOOK = L('Matériau', [200, 190, 176], [60, 50, 40])

/** Apparence à utiliser pour un nom de matériau de la bibliothèque. */
export function lookFor(materialName: string | null | undefined): MaterialLook {
  const n = materialName ?? ''
  for (const [re, look] of RULES) if (re.test(n)) return look
  return DEFAULT_LOOK
}

/**
 * Couleur d'un point selon son niveau de brûlure (0 à 255) : mélange entre la surface et la gravure.
 * `gain` règle l'intensité visuelle (1 = neutre) ; ce n'est PAS un modèle physique.
 */
export function shade(look: MaterialLook, level: number, gain: number, x: number, y: number): RGB {
  const t = Math.min(1, (level / 255) * gain)
  let k = 1
  if (look.grain) {
    // veinage déterministe : fines bandes horizontales légèrement ondulées
    k = 1 + 0.035 * Math.sin(y * 0.19 + Math.sin(x * 0.021) * 2.2) + 0.02 * Math.sin(y * 0.53 + 1.7)
  }
  const b = look.base, d = look.burn
  return [
    Math.max(0, Math.min(255, (b[0] + (d[0] - b[0]) * t) * k)),
    Math.max(0, Math.min(255, (b[1] + (d[1] - b[1]) * t) * k)),
    Math.max(0, Math.min(255, (b[2] + (d[2] - b[2]) * t) * k))
  ]
}
