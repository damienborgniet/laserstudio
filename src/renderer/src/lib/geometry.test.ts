import { describe, expect, it } from 'vitest'
import { boxInside, rotatedAabb, shiftInto, usableArea } from './geometry'

describe('géométrie', () => {
  it('rotatedAabb : 90° échange largeur et hauteur autour du centre', () => {
    const b = rotatedAabb({ x: 10, y: 10, w: 40, h: 20, rotation: 90 })
    expect(b.w).toBeCloseTo(20)
    expect(b.h).toBeCloseTo(40)
    expect(b.x + b.w / 2).toBeCloseTo(30)
    expect(b.y + b.h / 2).toBeCloseTo(20)
  })
  it('rotatedAabb : 45° d’un carré', () => {
    const b = rotatedAabb({ x: 0, y: 0, w: 10, h: 10, rotation: 45 })
    expect(b.w).toBeCloseTo(14.142, 2)
  })
  it('usableArea déduit la marge', () => {
    expect(usableArea({ x: 0, y: 0, width: 300, height: 200, margin: 5 })).toEqual({ x: 5, y: 5, w: 290, h: 190 })
  })
  it('shiftInto ramène une boîte dans la zone ou refuse', () => {
    const area = { x: 5, y: 5, w: 100, h: 100 }
    expect(shiftInto({ x: -10, y: 50, w: 20, h: 20 }, area)).toEqual({ dx: 15, dy: 0 })
    expect(shiftInto({ x: 90, y: 90, w: 30, h: 30 }, area)).toEqual({ dx: -15, dy: -15 })
    expect(shiftInto({ x: 0, y: 0, w: 120, h: 10 }, area)).toBeNull()
  })
  it('boxInside', () => {
    expect(boxInside({ x: 5, y: 5, w: 10, h: 10 }, { x: 0, y: 0, w: 20, h: 20 })).toBe(true)
    expect(boxInside({ x: 15, y: 5, w: 10, h: 10 }, { x: 0, y: 0, w: 20, h: 20 })).toBe(false)
  })
})
