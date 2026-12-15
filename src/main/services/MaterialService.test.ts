import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseService } from './DatabaseService'
import { MaterialService } from './MaterialService'
import { emptyProfile } from '../../shared/materials'

let dir: string, db: DatabaseService, svc: MaterialService
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'al-')); db = new DatabaseService(join(dir, 'a.sqlite')); svc = new MaterialService(db) })
afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })

const good = () => ({ ...emptyProfile(), name: 'Test', cutting: { power: 80, speed: 500, passes: 2, airAssist: true } })

describe('base et catalogue', () => {
  it('crée toutes les tables et un catalogue sans aucun réglage', () => {
    const tables = db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table'").map((t) => t.name)
    for (const t of ['materials','material_thicknesses','material_profiles','engraving_settings','cutting_settings','projects','project_elements','machine_settings','camera_settings','camera_calibrations','favorites','presets']) expect(tables).toContain(t)
    const list = svc.list()
    expect(list.length).toBe(18)
    expect(list.every((m) => m.thicknesses.length === 0)).toBe(true)
    expect(list.some((m) => /pvc/i.test(m.name))).toBe(false)
  })
  it('refuse PVC / vinyle / simili-cuir', () => {
    for (const n of ['PVC', 'Vinyle adhésif', 'Simili cuir']) expect(() => svc.createMaterial({ name: n, category: 'Autres', manufacturer: '', notes: '' })).toThrow(/chlore/)
  })
  it('refuse un doublon', () => {
    expect(() => svc.createMaterial({ name: 'MDF', category: 'Bois', manufacturer: '', notes: '' })).toThrow(/existe déjà/)
  })
})

describe('épaisseurs et profils', () => {
  it('cycle complet + cascade + favoris', () => {
    const mid = svc.createMaterial({ name: 'Frêne', category: 'Bois', manufacturer: '', notes: '' })
    const tid = svc.addThickness(mid, 3)
    expect(() => svc.addThickness(mid, 3)).toThrow(/existe déjà/)
    const pid = svc.createProfile(tid, good())
    svc.toggleFavorite('profile', pid)
    let m = svc.list().find((x) => x.id === mid)!
    expect(m.thicknesses[0].profiles[0]).toMatchObject({ name: 'Test', favorite: true, cutting: { power: 80, speed: 500, passes: 2, airAssist: true } })
    svc.updateProfile(pid, { ...good(), name: 'Renommé' })
    svc.duplicateProfile(pid)
    m = svc.list().find((x) => x.id === mid)!
    expect(m.thicknesses[0].profiles.map((p) => p.name)).toEqual(['Renommé', 'Renommé (copie)'])
    svc.deleteMaterial(mid)
    expect(db.get('SELECT COUNT(*) c FROM engraving_settings WHERE profile_id=?', pid)).toMatchObject({ c: 0 })
    expect(db.get("SELECT COUNT(*) c FROM favorites WHERE kind='profile'")).toMatchObject({ c: 0 })
  })
  it('valide les plages', () => {
    const tid = svc.addThickness(1, 3)
    expect(() => svc.createProfile(tid, { ...good(), cutting: { power: 150, speed: 100, passes: 1, airAssist: false } })).toThrow(/puissance/)
    expect(() => svc.createProfile(tid, { ...good(), cutting: { power: 50, speed: 100, passes: 0, airAssist: false } })).toThrow(/passes/)
    expect(() => svc.addThickness(1, -2)).toThrow()
  })
  it('duplique un matériau avec ses profils', () => {
    const tid = svc.addThickness(1, 4)
    svc.createProfile(tid, good())
    const nid = svc.duplicateMaterial(1)
    expect(svc.list().find((m) => m.id === nid)!.thicknesses[0].profiles).toHaveLength(1)
  })
})

describe('import / export / sauvegarde', () => {
  it('aller-retour et rejet des entrées dangereuses ou invalides', () => {
    const tid = svc.addThickness(1, 3)
    svc.createProfile(tid, good())
    const out = JSON.parse(JSON.stringify(svc.exportData()))
    expect(out.materials).toHaveLength(1)
    out.materials.push({ name: 'PVC', category: 'Autres', manufacturer: '', notes: '', thicknesses: [{ mm: 2, profiles: [good()] }] })
    const r = svc.importData(out)
    expect(r.profiles).toBe(1)
    expect(r.errors).toHaveLength(1)
    expect(() => svc.importData({ foo: 1 })).toThrow(/export/)
  })
  it('sauvegarde la base', () => {
    const dest = join(dir, 'copie.sqlite')
    db.backupTo(dest)
    expect(existsSync(dest)).toBe(true)
    const copy = new DatabaseService(dest)
    expect(new MaterialService(copy).list()).toHaveLength(18)
    copy.close()
  })
})
