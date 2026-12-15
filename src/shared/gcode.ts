/**
 * Validation d'un programme G-code avant envoi à la machine (fonctions pures, sans dépendance).
 *
 * Le générateur de Laser Studio n'utilise qu'un sous-ensemble minimal de GRBL : G0, G1, G21, G90, M4, M5, M8, M9 et les
 * mots X, Y, F, S. Cette liste blanche est volontairement étroite : le Falcon 2 n'a pas été validé commande par commande,
 * donc tout le reste (arcs, G92, commandes « $ », M3 en continu…) est refusé.
 */

export interface ProgramLimits {
  /** Course de travail autorisée (mm), à partir de X0 Y0. */
  maxX: number
  maxY: number
  /** Valeur S maximale (réglage `$30` du contrôleur). */
  sMax: number
  /** Vitesse d'avance maximale (mm/min). */
  feedMax: number
}

export interface ProgramReport {
  errors: string[]
  /** Nombre de lignes avec laser allumé (M4 actif) parcourues par G1. */
  laserMoves: number
}

const WORD = /^([GMXYFS])(-?\d+(?:\.\d+)?)$/
const MAX_ERRORS = 20

/**
 * Vérifie ligne par ligne : commandes autorisées, coordonnées dans la course, S et F bornés, programme qui se termine
 * par M5 (laser éteint), laser jamais allumé sans M5 final, aucune ligne de plus de 80 caractères.
 */
export function validateProgram(lines: string[], lim: ProgramLimits): ProgramReport {
  const errors: string[] = []
  const err = (i: number, msg: string): void => {
    if (errors.length < MAX_ERRORS) errors.push(`Ligne ${i + 1} : ${msg}`)
  }
  let laserOn = false
  let laserMoves = 0
  let haveFeed = false
  lines.forEach((raw, i) => {
    const line = raw.trim()
    if (!line) return err(i, 'ligne vide.')
    if (line.length > 80) return err(i, 'plus de 80 caractères.')
    const words = line.split(/\s+/)
    const w0 = words[0].toUpperCase()
    if (!['G0', 'G1', 'G21', 'G90', 'M4', 'M5', 'M8', 'M9'].includes(w0)) return err(i, `commande « ${words[0]} » non autorisée.`)
    let x: number | undefined, y: number | undefined, f: number | undefined, s: number | undefined
    for (const w of words.slice(1)) {
      const m = WORD.exec(w.toUpperCase())
      if (!m) return err(i, `mot « ${w} » invalide.`)
      const v = Number(m[2])
      if (!Number.isFinite(v)) return err(i, `valeur de « ${w} » invalide.`)
      if (m[1] === 'X') x = v
      else if (m[1] === 'Y') y = v
      else if (m[1] === 'F') f = v
      else if (m[1] === 'S') s = v
      else return err(i, `mot « ${w} » non autorisé ici.`)
    }
    const motion = w0 === 'G0' || w0 === 'G1'
    if (!motion && (x !== undefined || y !== undefined || f !== undefined) ) return err(i, 'coordonnée ou vitesse sur une commande qui n’en prend pas.')
    if (!motion && w0 !== 'M4' && s !== undefined) return err(i, 'puissance S sur une commande qui n’en prend pas.')
    if (w0 === 'G0' && (f !== undefined || s !== undefined)) return err(i, 'G0 ne prend ni F ni S.')
    if (motion) {
      if (x === undefined && y === undefined) return err(i, 'déplacement sans coordonnée.')
      if ((x !== undefined && (x < 0 || x > lim.maxX)) || (y !== undefined && (y < 0 || y > lim.maxY))) err(i, `destination hors de la course (0 à ${lim.maxX} × 0 à ${lim.maxY} mm).`)
    }
    if (f !== undefined) {
      if (f <= 0 || f > lim.feedMax) err(i, `vitesse F${f} hors limites (1 à ${lim.feedMax} mm/min).`)
      haveFeed = true
    }
    if (s !== undefined && (s < 0 || s > lim.sMax)) err(i, `puissance S${s} hors limites (0 à ${lim.sMax}).`)
    if (w0 === 'M4') {
      if (s === undefined || s <= 0) err(i, 'M4 sans puissance S positive.')
      laserOn = true
    }
    if (w0 === 'M5') laserOn = false
    if (w0 === 'G1') {
      if (!haveFeed) err(i, 'G1 avant toute vitesse F.')
      if (laserOn) laserMoves++
    }
  })
  const last = lines[lines.length - 1]?.trim().toUpperCase()
  if (laserOn || (lines.some((l) => /^M4\b/i.test(l.trim())) && !lines.some((l) => /^M5\b/i.test(l.trim())))) errors.push('Le programme laisse le laser allumé (M5 manquant).')
  if (lines.length && last !== 'M5' && last !== 'G0 X0 Y0') errors.push('Le programme doit se terminer par M5 (laser éteint).')
  return { errors, laserMoves }
}
