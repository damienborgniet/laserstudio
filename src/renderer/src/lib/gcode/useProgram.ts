import { useMemo } from 'react'
import { validateProgram } from '@shared/gcode'
import { useStore } from '@/store'
import { useLaser } from '@/lib/laser'
import { useRasters } from '@/lib/image/useRasters'
import { generateGcode, type GcodeResult } from './generate'

export interface Program {
  res: GcodeResult
  /** Raisons bloquantes (génération, photos, barrière de sécurité locale). Vide : le programme peut être proposé au lancement. */
  problems: string[]
  area: { width: number; height: number }
  /** Des photos sont encore en cours de préparation. */
  pending: boolean
  /** Programme complet, sans problème bloquant. */
  ok: boolean
}

/**
 * Programme G-code du projet courant, avec les limites lues sur le contrôleur quand il est connecté.
 * Un seul calcul partagé par l'aperçu et le lancement : ce qu'on regarde est ce qu'on lance.
 */
export function useProgram(): Program {
  const elements = useStore((s) => s.elements)
  const sheet = useStore((s) => s.sheet)
  const machine = useStore((s) => s.machine)
  const profile = useStore((s) => s.activeProfile)
  const settings = useLaser((l) => l.snap?.info?.settings)
  const area = useMemo(() => ({ width: settings?.['130'] ?? machine.width, height: settings?.['131'] ?? machine.height }), [settings, machine])
  const sMax = settings?.['30'] ?? 1000
  const rapid = Math.min(settings?.['110'] ?? 6000, settings?.['111'] ?? 6000)
  const feedMax = Math.min(6000, settings?.['110'] ?? 6000, settings?.['111'] ?? 6000)
  const { rasters, pending, errors: rasterErrors } = useRasters(elements)
  const laserMode = settings?.['32'] === undefined ? null : settings['32'] === 1
  const res = useMemo(() => generateGcode({ elements, sheet, profile, area, sMax, rapidSpeed: rapid, rasters, laserMode }), [elements, sheet, profile, area, sMax, rapid, rasters, laserMode])
  const check = useMemo(() => (res.errors.length ? null : validateProgram(res.lines, { maxX: area.width, maxY: area.height, sMax, feedMax })), [res, area, sMax, feedMax])
  const problems = [...rasterErrors, ...(pending ? [] : res.errors), ...(check?.errors ?? [])]
  return { res, problems, area, pending, ok: !pending && problems.length === 0 && res.lines.length > 0 }
}
