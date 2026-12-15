import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseService } from './DatabaseService'
import { ProjectService } from './ProjectService'
import { validateDoc } from './projectDoc'
import { DEFAULT_IMAGE_SETTINGS, type ImageAsset } from '../../shared/image'
import { PROJECT_FORMAT, type ProjectDoc } from '../../shared/projects'

let dir: string, db: DatabaseService, svc: ProjectService
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'ls-img-')); db = new DatabaseService(join(dir, 'a.sqlite')); svc = new ProjectService(db) })
afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const asset = (over: Partial<ImageAsset['source']> = {}, settings: object = {}): ImageAsset => ({
  source: { dataUrl: PNG, widthPx: 1, heightPx: 1, fileName: 'photo.png', ...over },
  settings: { ...DEFAULT_IMAGE_SETTINGS, mode: 'atkinson', contrast: 30, ...settings } as ImageAsset['settings']
})
const doc = (image?: unknown): ProjectDoc => ({
  format: PROJECT_FORMAT, version: 1, uuid: randomUUID(), name: 'Photo', createdAt: '2026-01-01T10:00:00.000Z', modifiedAt: '2026-01-01T10:00:00.000Z', revision: 0,
  sheet: { width: 300, height: 200, margin: 5, spacing: 5 }, machine: { width: 400, height: 415 }, material: null,
  elements: [
    { id: 'p', name: 'photo', markup: '<rect x="0" y="0" width="1" height="1"/>', viewBox: { x: 0, y: 0, w: 1, h: 1 }, x: 5, y: 5, w: 60, h: 60, rotation: 0, operation: 'cut', visible: true, ...(image ? { image: image as ImageAsset } : {}) },
    { id: 'v', name: 'rond', markup: '<circle cx="5" cy="5" r="5"/>', viewBox: { x: 0, y: 0, w: 10, h: 10 }, x: 80, y: 5, w: 10, h: 10, rotation: 0, operation: 'cut', visible: true }
  ]
})

describe('photos dans les projets', () => {
  it('enregistre et rouvre la photo et ses réglages à l\'identique ; un élément vectoriel reste sans photo', () => {
    const a = asset()
    const r = svc.save(doc(a), null)
    const o = svc.open(r.id)
    expect(o.elements[0].image).toEqual(a)
    expect(o.elements[0].operation).toBe('engrave') // une photo se grave toujours
    expect(o.elements[1].image).toBeUndefined()
  })

  it('met à jour les réglages d\'une photo', () => {
    const r = svc.save(doc(asset()), null)
    const o = svc.open(r.id)
    o.elements[0].image = asset({}, { mode: 'threshold', threshold: 90 })
    svc.save(o, r.id)
    expect(svc.open(r.id).elements[0].image?.settings).toMatchObject({ mode: 'threshold', threshold: 90 })
  })

  it('ramène les réglages hors limites dans leurs bornes', () => {
    const d = validateDoc(doc(asset({}, { brightness: 9999, lineInterval: 0, overscan: 99 })))
    expect(d.elements[0].image?.settings).toMatchObject({ brightness: 100, lineInterval: 0.03, overscan: 10 })
  })

  it.each([
    ['une image qui n\'est pas un PNG intégré', asset({ dataUrl: 'data:image/svg+xml;base64,PHN2Zy8+' })],
    ['une adresse externe', asset({ dataUrl: 'https://exemple.test/a.png' })],
    ['du texte piégé', asset({ dataUrl: 'data:image/png;base64,AAAA"><script>alert(1)</script>' })],
    ['des dimensions absurdes', asset({ widthPx: 999999 })],
    ['une taille nulle', asset({ heightPx: 0 })]
  ])('refuse %s', (_n, a) => {
    expect(() => validateDoc(doc(a))).toThrow()
  })

  it('refuse une photo sans image', () => {
    expect(() => validateDoc(doc({ settings: DEFAULT_IMAGE_SETTINGS }))).toThrow(/image manquante/)
  })

  it('la photo compte dans l\'empreinte du contenu (une retouche est détectée)', () => {
    const r = svc.save(doc(asset()), null)
    const h1 = (db.get<{ content_hash: string }>('SELECT content_hash FROM projects WHERE id=?', r.id) as { content_hash: string }).content_hash
    const o = svc.open(r.id)
    o.elements[0].image = asset({}, { contrast: -40 })
    svc.save(o, r.id)
    const h2 = (db.get<{ content_hash: string }>('SELECT content_hash FROM projects WHERE id=?', r.id) as { content_hash: string }).content_hash
    expect(h2).not.toBe(h1)
  })
})
