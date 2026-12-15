import { useEffect, useMemo, useState } from 'react'
import type { LaserElement } from '@/store'
import { rasterizeElement, type Raster } from './raster'

const keyOf = (e: LaserElement): string => `${e.id}|${e.x}|${e.y}|${e.w}|${e.h}|${e.rotation}|${JSON.stringify(e.image?.settings)}|${e.image?.source.dataUrl.length}|${e.image?.source.dataUrl.slice(-24)}`

/** Calcule (hors du fil principal des rendus) la grille de points de chaque photo visible. */
export function useRasters(elements: LaserElement[]): { rasters: Record<string, Raster>; pending: boolean; errors: string[] } {
  const photos = useMemo(() => elements.filter((e) => e.visible && e.image), [elements])
  const sig = photos.map(keyOf).join('\n')
  const [state, setState] = useState<{ sig: string; rasters: Record<string, Raster>; errors: string[] }>({ sig: '', rasters: {}, errors: [] })
  useEffect(() => {
    let alive = true
    void (async () => {
      const rasters: Record<string, Raster> = {}
      const errors: string[] = []
      for (const p of photos) {
        try { rasters[p.id] = await rasterizeElement(p) } catch (e) { errors.push(e instanceof Error ? e.message : `Photo « ${p.name} » illisible.`) }
      }
      if (alive) setState({ sig, rasters, errors })
    })()
    return () => { alive = false }
  }, [sig]) // eslint-disable-line react-hooks/exhaustive-deps
  return { rasters: state.rasters, pending: state.sig !== sig, errors: state.errors }
}
