// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { buildBox, DEFAULT_BOX } from '@shared/boxes'
import { useStore } from '@/store'
import { addBoxToSheet, fitReport, useBoxWizard } from './wizard'

const reset = (sheet: { width: number; height: number; margin: number; spacing: number }): void => {
  useStore.setState({ elements: [], selectedIds: [], sheet, past: [], future: [], toasts: [] })
}

describe('assistant de boîtes', () => {
  beforeEach(() => reset({ width: 400, height: 300, margin: 5, spacing: 3 }))

  it('ajoute chaque pièce à sa taille exacte, sans la déformer, et ne laisse rien déborder', async () => {
    const r = buildBox({ ...DEFAULT_BOX, lid: 'lip' })
    expect(await addBoxToSheet(r, false)).toBe(true)
    const els = useStore.getState().elements
    expect(els).toHaveLength(r.panels.length)
    for (const p of r.panels) {
      const e = els.find((x) => x.name === `Boîte · ${p.name}`)!
      expect(e).toBeTruthy()
      expect(e.w).toBeCloseTo(p.bbox.w, 9)
      expect(e.h).toBeCloseTo(p.bbox.h, 9)
      expect(e.viewBox).toEqual({ x: 0, y: 0, w: p.bbox.w, h: p.bbox.h })
      expect(e.operation).toBe('cut')
      expect(e.x).toBeGreaterThanOrEqual(5 - 1e-6)
      expect(e.y).toBeGreaterThanOrEqual(5 - 1e-6)
    }
    expect(useStore.getState().past.length).toBe(1) // une seule étape d'annulation pour toute la boîte
  })

  it('refuse d’ajouter (et de réduire) quand une pièce ne tient pas sur la plaque', async () => {
    reset({ width: 100, height: 80, margin: 5, spacing: 3 })
    const r = buildBox({ ...DEFAULT_BOX, lid: 'closed' })
    const rep = fitReport(r, useStore.getState().sheet)
    expect(rep.tooBig.length).toBeGreaterThan(0)
    expect(await addBoxToSheet(r, false)).toBe(false)
    expect(useStore.getState().elements).toHaveLength(0)
  })

  it('n’ajoute rien quand la boîte a des erreurs', async () => {
    const r = buildBox({ ...DEFAULT_BOX, width: 5, depth: 5, height: 3 })
    expect(r.errors.length).toBeGreaterThan(0)
    expect(await addBoxToSheet(r, false)).toBe(false)
    expect(useStore.getState().elements).toHaveLength(0)
  })

  it('une pièce qui ne tient qu’en la tournant est acceptée', () => {
    const r = buildBox({ ...DEFAULT_BOX, lid: 'none' })
    const wide = Math.max(...r.panels.map((p) => p.bbox.w))
    const tall = Math.max(...r.panels.map((p) => p.bbox.h))
    expect(fitReport(r, { width: tall + 10, height: wide + 10, margin: 5 }).tooBig).toEqual([])
  })

  it('mémorise les réglages et les normalise', () => {
    useBoxWizard.getState().set({ width: 150, kerf: 99 })
    expect(useBoxWizard.getState().params.width).toBe(150)
    expect(useBoxWizard.getState().params.kerf).toBe(1)
    expect(JSON.parse(localStorage.getItem('laserstudio.box')!).width).toBe(150)
    useBoxWizard.getState().reset()
    expect(useBoxWizard.getState().params).toEqual(DEFAULT_BOX)
  })
})
