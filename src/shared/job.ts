/**
 * Suivi d'un travail de découpe : durée estimée de chaque ligne et avancement (fonctions pures).
 *
 * Distinction à respecter à l'affichage :
 *  - le temps ÉCOULÉ est une MESURE (horloge, hors pauses) ;
 *  - le temps RESTANT est une ESTIMATION : durée prévue du parcours restant (longueur / vitesse, sans les accélérations),
 *    corrigée du rythme réellement observé une fois le travail assez avancé.
 *  - l'avancement compte les lignes déjà exécutées par la machine, estimées par une borne basse : lignes acquittées moins la
 *    capacité du planificateur du contrôleur (une ligne acquittée peut y attendre encore) ; il ne recule jamais.
 */

const num = (line: string, axis: 'X' | 'Y' | 'F'): number | undefined => {
  const m = new RegExp(`${axis}(-?\\d+(?:\\.\\d+)?)`).exec(line)
  return m ? Number(m[1]) : undefined
}

/** Durée cumulée (secondes) à la fin de chaque ligne. G0 se fait à la vitesse rapide, G1 à la dernière vitesse F. */
export function lineSeconds(lines: string[], rapidMmMin: number): number[] {
  const cum: number[] = []
  let x = 0, y = 0, feed = 0, t = 0
  for (const raw of lines) {
    const l = raw.trim().toUpperCase()
    const m = /^G([01])\b/.exec(l)
    if (m) {
      const nx = num(l, 'X') ?? x, ny = num(l, 'Y') ?? y
      const f = num(l, 'F')
      if (f !== undefined && f > 0) feed = f
      const speed = m[1] === '0' ? rapidMmMin : feed
      const d = Math.hypot(nx - x, ny - y)
      if (d > 0 && speed > 0) t += (d / speed) * 60
      x = nx
      y = ny
    }
    cum.push(t)
  }
  return cum
}

export interface JobEstimate {
  /** Part du travail exécutée, de 0 à 1 (estimée). */
  fraction: number
  /** Durée prévue du travail (s), d'après le parcours. */
  estTotalS: number
  /** Temps restant estimé (s), ou null si la durée prévue est nulle. */
  estRemainingS: number | null
  /** Rythme observé (temps réel / temps prévu), ou null tant que le travail n'est pas assez avancé. */
  pace: number | null
}

/**
 * @param cum durée cumulée par ligne (voir lineSeconds)
 * @param executed nombre de lignes déjà exécutées par la machine
 * @param activeS temps de travail mesuré, hors pauses (s)
 * @param finished le travail est terminé (reste 0, avancement 100 %)
 */
export function estimateJob(cum: number[], executed: number, activeS: number, finished: boolean): JobEstimate {
  const total = cum.length ? cum[cum.length - 1] : 0
  if (finished) return { fraction: 1, estTotalS: total, estRemainingS: 0, pace: null }
  const n = Math.max(0, Math.min(Math.floor(executed), cum.length))
  const doneS = n > 0 ? cum[n - 1] : 0
  const fraction = total > 0 ? Math.min(1, doneS / total) : cum.length ? n / cum.length : 0
  // Le rythme n'est fiable qu'une fois une partie significative parcourue.
  const pace = doneS >= 10 && activeS >= 15 && fraction >= 0.05 ? Math.min(3, Math.max(0.5, activeS / doneS)) : null
  return { fraction, estTotalS: total, estRemainingS: total > 0 ? Math.max(0, (total - doneS) * (pace ?? 1)) : null, pace }
}
