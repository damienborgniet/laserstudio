import { describe, expect, it } from 'vitest'
import { rotatedAabb } from './geometry'
import { withRotation, withSize, normalizeAngle } from './transform'

const area = { x: 5, y: 5, w: 100, h: 60 }
const el = { x: 5, y: 5, w: 50, h: 20, rotation: 0 }

describe('transform', () => {
  it('agrandit autour du centre puis recale dans la zone', () => {
    const r = withSize(el, 60, 24, area)!
    const b = rotatedAabb(r)
    expect(b.x).toBeGreaterThanOrEqual(5 - 1e-9)
    expect(b.y).toBeGreaterThanOrEqual(5 - 1e-9)
  })
  it('refuse une taille qui dépasse la plaque', () => {
    expect(withSize(el, 120, 30, area)).toBeNull()
  })
  it('refuse une rotation impossible et accepte une rotation qui tient', () => {
    expect(withRotation({ x: 5, y: 5, w: 100, h: 20, rotation: 0 }, 90, area)).toBeNull()
    expect(withRotation(el, 90, area)).not.toBeNull()
  })
  it('normalise les angles', () => {
    expect(normalizeAngle(270)).toBe(-90)
    expect(normalizeAngle(-190)).toBe(170)
    expect(normalizeAngle(360)).toBe(0)
  })
})
