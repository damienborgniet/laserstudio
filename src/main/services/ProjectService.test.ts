import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseService } from './DatabaseService'
import { ProjectService, RecoveryStore } from './ProjectService'
import { emptyProfile } from '../../shared/materials'
import { PROJECT_FORMAT, type ProjectDoc } from '../../shared/projects'

let dir: string, db: DatabaseService, svc: ProjectService
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'ls-')); db = new DatabaseService(join(dir, 'a.sqlite')); svc = new ProjectService(db) })
afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })

const doc = (over: Partial<ProjectDoc> = {}): ProjectDoc => ({
  format: PROJECT_FORMAT, version: 1, uuid: randomUUID(), name: 'Boîte', createdAt: '2026-01-01T10:00:00.000Z', modifiedAt: '2026-01-01T10:00:00.000Z', revision: 0,
  sheet: { width: 300, height: 200, margin: 5, spacing: 5 }, machine: { width: 400, height: 415 },
  material: { materialName: 'Tilleul', thicknessMm: 3, profile: { ...emptyProfile(), id: 0, favorite: false, name: 'Test', cutting: { power: 100, speed: 550, passes: 1, airAssist: false } } },
  elements: [
    { id: 'a', name: 'carré.svg', markup: '<rect width="10" height="10"/>', viewBox: { x: 0, y: 0, w: 10, h: 10 }, x: 5, y: 5, w: 20, h: 20, rotation: 15, operation: 'cut', visible: true },
    { id: 'b', name: 'rond.svg', markup: '<circle cx="5" cy="5" r="5"/>', viewBox: { x: 0, y: 0, w: 10, h: 10 }, x: 40, y: 5, w: 10, h: 10, rotation: 0, operation: 'engrave', visible: false }
  ],
  ...over
})

describe('projets', () => {
  it('enregistre puis rouvre à l’identique (positions, dimensions, profil)', () => {
    const d = doc()
    const r = svc.save(d, null)
    expect(r.revision).toBe(1)
    const o = svc.open(r.id)
    expect(o.elements).toEqual(d.elements)
    expect(o.sheet).toEqual(d.sheet)
    expect(o.material?.profile.cutting).toMatchObject({ power: 100, speed: 550 })
    expect(o.machine).toEqual(d.machine)
    const [s] = svc.list()
    expect(s).toMatchObject({ name: 'Boîte', elementCount: 2, materialName: 'Tilleul', thicknessMm: 3, revision: 1 })
    expect(s.thumbnail).toContain('<svg')
  })

  it('met à jour en incrémentant la révision et refuse une modification concurrente', () => {
    const r = svc.save(doc(), null)
    const o = svc.open(r.id)
    const r2 = svc.save({ ...o, name: 'Boîte v2' }, r.id)
    expect(r2.revision).toBe(2)
    expect(() => svc.save({ ...o, name: 'périmé' }, r.id)).toThrow(/modifié ailleurs/)
    expect(svc.open(r.id).name).toBe('Boîte v2')
  })

  it('renomme, duplique (nouvel uuid), met en favori, supprime avec pierre tombale', () => {
    const r = svc.save(doc(), null)
    svc.rename(r.id, 'Renommé')
    const copyId = svc.duplicate(r.id)
    const copy = svc.open(copyId)
    expect(copy.uuid).not.toBe(r.uuid)
    expect(copy.name).toContain('(copie)')
    expect(copy.elements).toHaveLength(2)
    svc.toggleFavorite(r.id)
    expect(svc.list().find((p) => p.id === r.id)!.favorite).toBe(true)
    svc.remove(r.id)
    expect(svc.list().map((p) => p.id)).toEqual([copyId])
    expect(() => svc.open(r.id)).toThrow(/introuvable/)
    const tomb = svc.syncState().find((e) => e.uuid === r.uuid)!
    expect(tomb.deleted).toBe(true)
    expect(tomb.revision).toBeGreaterThan(r.revision)
  })

  it('refuse les documents invalides ou dangereux', () => {
    expect(() => svc.save({ foo: 1 }, null)).toThrow(/pas un projet/)
    expect(() => svc.save(doc({ uuid: 'x' }), null)).toThrow(/Identifiant/)
    const bad = doc()
    bad.elements[0].markup = '<script>alert(1)</script>'
    expect(() => svc.save(bad, null)).toThrow(/contenu actif/)
    const bad2 = doc()
    bad2.elements[0].markup = '<rect onclick="x()" width="1" height="1"/>'
    expect(() => svc.save(bad2, null)).toThrow(/contenu actif/)
    const bad3 = doc()
    bad3.elements[0].w = Number.NaN
    expect(() => svc.save(bad3, null)).toThrow()
    const dup = doc()
    svc.save(dup, null)
    expect(() => svc.save(dup, null)).toThrow(/existe déjà/)
  })

  it('importe un document : copie locale, nouvel uuid si déjà présent', () => {
    const d = doc()
    const a = svc.importDocument(d)
    const b = svc.importDocument(d)
    expect(svc.open(a.id).uuid).toBe(d.uuid)
    expect(svc.open(b.id).uuid).not.toBe(d.uuid)
    expect(b.name).toContain('(importé)')
  })

  it('état de synchronisation : uuid, révision, empreinte', () => {
    const r = svc.save(doc(), null)
    const e = svc.syncState().find((x) => x.uuid === r.uuid)!
    expect(e).toMatchObject({ kind: 'project', revision: 1, deleted: false })
    expect(e.hash).toMatch(/^[0-9a-f]{64}$/)
  })
})

describe('modèles SVG', () => {
  const t = { name: 'Gabarit', markup: '<path d="M0 0H10V10Z"/>', viewBox: { x: 0, y: 0, w: 10, h: 10 }, widthMm: 40, heightMm: 40 }
  it('enregistre, renomme, supprime', () => {
    const id = svc.saveTemplate(t)
    expect(svc.listTemplates()[0]).toMatchObject({ name: 'Gabarit', widthMm: 40 })
    svc.renameTemplate(id, 'Autre')
    expect(svc.listTemplates()[0].name).toBe('Autre')
    svc.deleteTemplate(id)
    expect(svc.listTemplates()).toHaveLength(0)
    expect(svc.syncState().some((e) => e.kind === 'template' && e.deleted)).toBe(true)
  })
  it('refuse un SVG actif', () => {
    expect(() => svc.saveTemplate({ ...t, markup: '<script/>' })).toThrow(/contenu actif/)
  })
})

describe('récupération', () => {
  it('écrit, relit, efface ; ignore un fichier corrompu', () => {
    const rs = new RecoveryStore(join(dir, 'rec', 'recovery.json'))
    expect(rs.read()).toBeNull()
    rs.write({ savedAt: '', projectId: 7, doc: doc() })
    const r = rs.read()!
    expect(r.projectId).toBe(7)
    expect(r.doc.elements).toHaveLength(2)
    rs.clear()
    expect(rs.read()).toBeNull()
    writeFileSync(join(dir, 'rec', 'recovery.json'), '{"savedAt":"x","doc":{')
    expect(rs.read()).toBeNull()
    expect(existsSync(join(dir, 'rec', 'recovery.json'))).toBe(false)
  })
})
