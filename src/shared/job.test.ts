import { describe, expect, it } from 'vitest'
import { estimateJob, lineSeconds } from './job'

describe('lineSeconds', () => {
  it('cumule la durée : G0 à la vitesse rapide, G1 à la dernière vitesse F', () => {
    const cum = lineSeconds(['G21', 'G90', 'M5', 'G0 X60 Y0', 'M4 S500', 'G1 X60 Y30 F600', 'G1 X0 Y30', 'M5'], 6000)
    expect(cum).toHaveLength(8)
    expect(cum[3]).toBeCloseTo(0.6, 9) // 60 mm à 6000 mm/min
    expect(cum[5]).toBeCloseTo(0.6 + 3, 9) // 30 mm à 600 mm/min
    expect(cum[6]).toBeCloseTo(0.6 + 3 + 6, 9) // 60 mm à 600 mm/min (F conservé)
    expect(cum[7]).toBe(cum[6])
    for (let i = 1; i < cum.length; i++) expect(cum[i]).toBeGreaterThanOrEqual(cum[i - 1])
  })

  it('ne compte rien sans déplacement, ni sans vitesse', () => {
    expect(lineSeconds(['G21', 'M5'], 6000)).toEqual([0, 0])
    expect(lineSeconds(['G1 X10 Y0'], 6000)).toEqual([0]) // aucune vitesse F : durée inconnue, pas inventée
  })
})

describe('estimateJob', () => {
  const cum = [0, 10, 20, 40, 60, 100]

  it('donne l’avancement d’après les lignes exécutées', () => {
    expect(estimateJob(cum, 0, 0, false).fraction).toBe(0)
    expect(estimateJob(cum, 4, 5, false).fraction).toBeCloseTo(0.4, 9)
    expect(estimateJob(cum, 99, 5, false).fraction).toBe(1)
    expect(estimateJob(cum, -3, 5, false).fraction).toBe(0)
  })

  it('estime le temps restant d’après le parcours tant que le rythme réel n’est pas fiable', () => {
    const e = estimateJob(cum, 3, 4, false) // 3 lignes exécutées : 20 s de parcours faites
    expect(e.pace).toBeNull()
    expect(e.estTotalS).toBe(100)
    expect(e.estRemainingS).toBeCloseTo(80, 9)
  })

  it('corrige l’estimation avec le rythme réellement observé, borné', () => {
    const slow = estimateJob(cum, 4, 80, false) // 40 s prévues faites en 80 s : deux fois plus lent
    expect(slow.pace).toBeCloseTo(2, 9)
    expect(slow.estRemainingS).toBeCloseTo(120, 9)
    const absurd = estimateJob(cum, 4, 6000, false)
    expect(absurd.pace).toBe(3)
    const fast = estimateJob(cum, 4, 20, false)
    expect(fast.pace).toBe(0.5)
  })

  it('un travail terminé est à 100 % et sans temps restant', () => {
    const e = estimateJob(cum, 0, 50, true)
    expect(e.fraction).toBe(1)
    expect(e.estRemainingS).toBe(0)
  })

  it('un travail sans durée prévue n’invente pas de temps restant', () => {
    const e = estimateJob([0, 0, 0], 1, 5, false)
    expect(e.estRemainingS).toBeNull()
    expect(e.fraction).toBeCloseTo(1 / 3, 9)
  })
})
