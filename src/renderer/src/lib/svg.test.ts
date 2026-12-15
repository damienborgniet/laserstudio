// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { parseLengthMm, parseSvg, SvgImportError } from './svg'

describe('parseLengthMm', () => {
  it('convertit les unités usuelles en mm', () => {
    expect(parseLengthMm('72mm')).toBeCloseTo(72)
    expect(parseLengthMm('2cm')).toBeCloseTo(20)
    expect(parseLengthMm('1in')).toBeCloseTo(25.4)
    expect(parseLengthMm('96')).toBeCloseTo(25.4)
    expect(parseLengthMm('96px')).toBeCloseTo(25.4)
    expect(parseLengthMm('72pt')).toBeCloseTo(25.4)
  })
  it('refuse les valeurs inexploitables', () => {
    expect(parseLengthMm('50%')).toBeNull()
    expect(parseLengthMm('abc')).toBeNull()
    expect(parseLengthMm('')).toBeNull()
    expect(parseLengthMm('-3mm')).toBeNull()
  })
})

describe('parseSvg', () => {
  it('conserve les dimensions physiques', () => {
    const r = parseSvg('a.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="72mm" height="50mm" viewBox="0 0 72 50"><rect width="72" height="50"/></svg>')
    expect(r.widthMm).toBeCloseTo(72)
    expect(r.heightMm).toBeCloseTo(50)
  })
  it('déduit les mm d’un viewBox seul (1 unité = 1 px)', () => {
    const r = parseSvg('b.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 48"><path d="M0 0h96v48z"/></svg>')
    expect(r.widthMm).toBeCloseTo(25.4)
    expect(r.heightMm).toBeCloseTo(12.7)
  })
  it('retire scripts et gestionnaires d’événements', () => {
    const r = parseSvg('c.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="10mm" height="10mm"><script>alert(1)</script><rect width="10" height="10" onclick="x()"/></svg>')
    expect(r.markup).not.toContain('script')
    expect(r.markup).not.toContain('onclick')
  })
  it('rejette un SVG invalide ou sans dimensions', () => {
    expect(() => parseSvg('d.svg', '<svg><')).toThrow(SvgImportError)
    expect(() => parseSvg('e.svg', '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>')).toThrow(SvgImportError)
    expect(() => parseSvg('f.svg', '<html/>')).toThrow(SvgImportError)
  })
})
