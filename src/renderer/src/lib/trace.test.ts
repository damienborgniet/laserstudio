// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { LaserElement } from '@/store'
import { contourStrokes, orderStrokes, pathLength, piecesFrame, sheetFrame, toWork } from './trace'

const sheet = { width: 300, height: 200, margin: 5, spacing: 5 }
const el = (p: Partial<LaserElement>): LaserElement => ({
  id: 'a', name: 'a', markup: '<rect x="0" y="0" width="20" height="10"/>', viewBox: { x: 0, y: 0, w: 20, h: 10 },
  x: 10, y: 30, w: 20, h: 10, rotation: 0, operation: 'cut', visible: true, ...p
})

describe('tracés de repérage', () => {
  it('l’origine est le coin avant gauche de la plaque (bas gauche à l’écran)', () => {
    expect(toWork(0, 200, sheet)).toEqual([0, 0])
    expect(toWork(300, 0, sheet)).toEqual([300, 200])
    expect(sheetFrame(sheet)[0]).toEqual([[0, 200], [300, 200], [300, 0], [0, 0], [0, 200]])
  })

  it('cadre des pièces : boîte englobante, pièces masquées ignorées', () => {
    const f = piecesFrame([el({}), el({ id: 'b', x: 100, y: 100, visible: false })], sheet)
    expect(f[0]).toEqual([[10, 170], [30, 170], [30, 160], [10, 160], [10, 170]])
    expect(piecesFrame([], sheet)).toEqual([])
  })

  it('contours réels, y compris courbes et rotation', () => {
    const c = el({ markup: '<circle cx="10" cy="10" r="10"/>', viewBox: { x: 0, y: 0, w: 20, h: 20 }, w: 20, h: 20, x: 50, y: 50 })
    const { strokes, approximated } = contourStrokes([c], sheet)
    expect(approximated).toBe(0)
    expect(strokes).toHaveLength(1)
    const xs = strokes[0].map((p) => p[0]), ys = strokes[0].map((p) => p[1])
    expect(Math.min(...xs)).toBeCloseTo(50, 0)
    expect(Math.max(...xs)).toBeCloseTo(70, 0)
    expect(Math.min(...ys)).toBeCloseTo(130, 0)
    expect(Math.max(...ys)).toBeCloseTo(150, 0)
    expect(strokes[0][0]).toEqual(strokes[0][strokes[0].length - 1])

    const r = contourStrokes([el({ rotation: 90 })], sheet).strokes[0]
    const rx = r.map((p) => p[0])
    expect(Math.max(...rx) - Math.min(...rx)).toBeCloseTo(10, 1) // 20 × 10 tourné de 90° → 10 de large
  })

  it('un SVG sans contour lisible est approché par son rectangle et signalé', () => {
    const { strokes, approximated } = contourStrokes([el({ markup: '<text>A</text>' })], sheet)
    expect(approximated).toBe(1)
    expect(strokes[0]).toHaveLength(5)
  })

  it('ordonne au plus proche voisin et mesure la longueur', () => {
    const a: Array<[number, number]> = [[100, 0], [110, 0]], b: Array<[number, number]> = [[5, 0], [10, 0]]
    expect(orderStrokes([a, b])).toEqual([b, a])
    expect(pathLength([b])).toBeCloseTo(5 + 5, 5)
  })
})
