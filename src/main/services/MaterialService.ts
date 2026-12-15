import type { DatabaseService } from './DatabaseService'
import {
  CATEGORIES, FORBIDDEN_MSG, FORBIDDEN_RE,
  type ExportFile, type Material, type MaterialInput, type Profile, type ProfileInput, type Source, type Thickness
} from '../../shared/materials'

export class ValidationError extends Error {}

const SOURCES: Source[] = ['personal', 'manufacturer', 'community']
const MODES = ['fill', 'line', 'image']
const num = (v: unknown, min: number, max: number, label: string): number => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw new ValidationError(`${label} : valeur attendue entre ${min} et ${max}.`)
  return v
}
const int = (v: unknown, min: number, max: number, label: string): number => {
  if (num(v, min, max, label) % 1 !== 0) throw new ValidationError(`${label} : nombre entier attendu.`)
  return v as number
}

export function validateMaterial(m: MaterialInput): MaterialInput {
  const name = String(m?.name ?? '').trim()
  if (!name || name.length > 80) throw new ValidationError('Le nom du matériau est obligatoire (80 caractères max).')
  if (FORBIDDEN_RE.test(name) || FORBIDDEN_RE.test(String(m.manufacturer ?? ''))) throw new ValidationError(FORBIDDEN_MSG)
  if (!CATEGORIES.includes(m.category)) throw new ValidationError('Catégorie inconnue.')
  return { name, category: m.category, manufacturer: String(m.manufacturer ?? '').trim().slice(0, 80), notes: String(m.notes ?? '').slice(0, 1000) }
}

export function validateProfile(p: ProfileInput): ProfileInput {
  const name = String(p?.name ?? '').trim()
  if (!name || name.length > 80) throw new ValidationError('Le nom du profil est obligatoire (80 caractères max).')
  if (!SOURCES.includes(p.source)) throw new ValidationError('Source inconnue.')
  if (!MODES.includes(p.engraving?.mode)) throw new ValidationError('Mode de gravure inconnu.')
  return {
    name, source: p.source, notes: String(p.notes ?? '').slice(0, 1000),
    engraving: {
      power: num(p.engraving.power, 0, 100, 'Gravure · puissance'), speed: num(p.engraving.speed, 0, 60000, 'Gravure · vitesse'),
      passes: int(p.engraving.passes, 1, 100, 'Gravure · passes'), lineInterval: num(p.engraving.lineInterval, 0.01, 5, 'Gravure · intervalle'),
      mode: p.engraving.mode
    },
    cutting: {
      power: num(p.cutting?.power, 0, 100, 'Découpe · puissance'), speed: num(p.cutting.speed, 0, 60000, 'Découpe · vitesse'),
      passes: int(p.cutting.passes, 1, 100, 'Découpe · passes'), airAssist: Boolean(p.cutting.airAssist)
    }
  }
}

const validThickness = (mm: number): number => num(mm, 0.1, 100, 'Épaisseur')

interface ProfileRow {
  id: number; thickness_id: number; name: string; source: Source; notes: string
  e_power: number; e_speed: number; e_passes: number; e_interval: number; e_mode: ProfileInput['engraving']['mode']
  c_power: number; c_speed: number; c_passes: number; c_air: number
}

export class MaterialService {
  constructor(private readonly d: DatabaseService) {}

  list(): Material[] {
    const favM = new Set(this.d.all<{ ref_id: number }>("SELECT ref_id FROM favorites WHERE kind='material'").map((r) => r.ref_id))
    const favP = new Set(this.d.all<{ ref_id: number }>("SELECT ref_id FROM favorites WHERE kind='profile'").map((r) => r.ref_id))
    const profiles = this.d.all<ProfileRow>(`
      SELECT p.id, p.thickness_id, p.name, p.source, p.notes,
             e.power e_power, e.speed e_speed, e.passes e_passes, e.line_interval e_interval, e.mode e_mode,
             c.power c_power, c.speed c_speed, c.passes c_passes, c.air_assist c_air
      FROM material_profiles p JOIN engraving_settings e ON e.profile_id = p.id JOIN cutting_settings c ON c.profile_id = p.id
      ORDER BY p.id`)
    const byThickness = new Map<number, Profile[]>()
    for (const r of profiles) {
      const prof: Profile = {
        id: r.id, name: r.name, source: r.source, notes: r.notes, favorite: favP.has(r.id),
        engraving: { power: r.e_power, speed: r.e_speed, passes: r.e_passes, lineInterval: r.e_interval, mode: r.e_mode },
        cutting: { power: r.c_power, speed: r.c_speed, passes: r.c_passes, airAssist: !!r.c_air }
      }
      byThickness.set(r.thickness_id, [...(byThickness.get(r.thickness_id) ?? []), prof])
    }
    const thick = this.d.all<{ id: number; material_id: number; thickness_mm: number }>('SELECT * FROM material_thicknesses ORDER BY thickness_mm')
    const byMat = new Map<number, Thickness[]>()
    for (const t of thick) byMat.set(t.material_id, [...(byMat.get(t.material_id) ?? []), { id: t.id, mm: t.thickness_mm, profiles: byThickness.get(t.id) ?? [] }])
    return this.d
      .all<{ id: number; name: string; category: Material['category']; manufacturer: string; notes: string; builtin: number }>('SELECT * FROM materials ORDER BY name COLLATE NOCASE')
      .map((m) => ({ id: m.id, name: m.name, category: m.category, manufacturer: m.manufacturer, notes: m.notes, builtin: !!m.builtin, favorite: favM.has(m.id), thicknesses: byMat.get(m.id) ?? [] }))
  }

  createMaterial(input: MaterialInput): number {
    const m = validateMaterial(input)
    try {
      return this.d.run('INSERT INTO materials (name, category, manufacturer, notes) VALUES (?,?,?,?)', m.name, m.category, m.manufacturer, m.notes)
    } catch (e) {
      throw this.friendly(e, 'Un matériau de ce nom existe déjà dans cette catégorie.')
    }
  }

  updateMaterial(id: number, input: MaterialInput): void {
    const m = validateMaterial(input)
    try {
      this.d.run('UPDATE materials SET name=?, category=?, manufacturer=?, notes=? WHERE id=?', m.name, m.category, m.manufacturer, m.notes, id)
    } catch (e) {
      throw this.friendly(e, 'Un matériau de ce nom existe déjà dans cette catégorie.')
    }
  }

  deleteMaterial(id: number): void {
    this.d.transaction(() => {
      this.d.run("DELETE FROM favorites WHERE kind='profile' AND ref_id IN (SELECT p.id FROM material_profiles p JOIN material_thicknesses t ON t.id=p.thickness_id WHERE t.material_id=?)", id)
      this.d.run("DELETE FROM favorites WHERE kind='material' AND ref_id=?", id)
      this.d.run('DELETE FROM materials WHERE id=?', id)
    })
  }

  duplicateMaterial(id: number): number {
    const src = this.list().find((m) => m.id === id)
    if (!src) throw new ValidationError('Matériau introuvable.')
    return this.d.transaction(() => {
      let name = `${src.name} (copie)`
      for (let i = 2; this.d.get('SELECT 1 FROM materials WHERE name=? AND category=?', name, src.category); i++) name = `${src.name} (copie ${i})`
      const nid = this.createMaterial({ name, category: src.category, manufacturer: src.manufacturer, notes: src.notes })
      for (const t of src.thicknesses) {
        const tid = this.addThickness(nid, t.mm)
        for (const p of t.profiles) this.createProfile(tid, { name: p.name, source: p.source, notes: p.notes, engraving: p.engraving, cutting: p.cutting })
      }
      return nid
    })
  }

  toggleFavorite(kind: 'material' | 'profile', id: number): void {
    if (this.d.get('SELECT 1 FROM favorites WHERE kind=? AND ref_id=?', kind, id)) this.d.run('DELETE FROM favorites WHERE kind=? AND ref_id=?', kind, id)
    else this.d.run('INSERT INTO favorites (kind, ref_id) VALUES (?,?)', kind, id)
  }

  addThickness(materialId: number, mm: number): number {
    const v = validThickness(mm)
    try {
      return this.d.run('INSERT INTO material_thicknesses (material_id, thickness_mm) VALUES (?,?)', materialId, v)
    } catch (e) {
      throw this.friendly(e, `L'épaisseur ${v} mm existe déjà pour ce matériau.`)
    }
  }

  deleteThickness(id: number): void {
    this.d.transaction(() => {
      this.d.run("DELETE FROM favorites WHERE kind='profile' AND ref_id IN (SELECT id FROM material_profiles WHERE thickness_id=?)", id)
      this.d.run('DELETE FROM material_thicknesses WHERE id=?', id)
    })
  }

  createProfile(thicknessId: number, input: ProfileInput): number {
    const p = validateProfile(input)
    return this.d.transaction(() => {
      const id = this.d.run('INSERT INTO material_profiles (thickness_id, name, source, notes) VALUES (?,?,?,?)', thicknessId, p.name, p.source, p.notes)
      this.writeSettings(id, p, false)
      return id
    })
  }

  updateProfile(id: number, input: ProfileInput): void {
    const p = validateProfile(input)
    this.d.transaction(() => {
      this.d.run('UPDATE material_profiles SET name=?, source=?, notes=? WHERE id=?', p.name, p.source, p.notes, id)
      this.writeSettings(id, p, true)
    })
  }

  private writeSettings(id: number, p: ProfileInput, replace: boolean): void {
    const verb = replace ? 'INSERT OR REPLACE' : 'INSERT'
    this.d.run(`${verb} INTO engraving_settings (profile_id, power, speed, passes, line_interval, mode) VALUES (?,?,?,?,?,?)`, id, p.engraving.power, p.engraving.speed, p.engraving.passes, p.engraving.lineInterval, p.engraving.mode)
    this.d.run(`${verb} INTO cutting_settings (profile_id, power, speed, passes, air_assist) VALUES (?,?,?,?,?)`, id, p.cutting.power, p.cutting.speed, p.cutting.passes, p.cutting.airAssist ? 1 : 0)
  }

  deleteProfile(id: number): void {
    this.d.transaction(() => {
      this.d.run("DELETE FROM favorites WHERE kind='profile' AND ref_id=?", id)
      this.d.run('DELETE FROM material_profiles WHERE id=?', id)
    })
  }

  duplicateProfile(id: number): number {
    for (const m of this.list()) for (const t of m.thicknesses) {
      const p = t.profiles.find((x) => x.id === id)
      if (p) return this.createProfile(t.id, { name: `${p.name} (copie)`.slice(0, 80), source: 'personal', notes: p.notes, engraving: p.engraving, cutting: p.cutting })
    }
    throw new ValidationError('Profil introuvable.')
  }

  exportData(): ExportFile {
    return {
      format: 'atelierlaser-materials', version: 1,
      materials: this.list().filter((m) => !m.builtin || m.thicknesses.length).map((m) => ({
        name: m.name, category: m.category, manufacturer: m.manufacturer, notes: m.notes,
        thicknesses: m.thicknesses.filter((t) => t.profiles.length).map((t) => ({ mm: t.mm, profiles: t.profiles.map((p) => ({ name: p.name, source: p.source, notes: p.notes, engraving: p.engraving, cutting: p.cutting })) }))
      })).filter((m) => m.thicknesses.length)
    }
  }

  /** Fusionne un fichier exporté. Tout est validé avant la moindre écriture ; une entrée invalide est signalée et ignorée. */
  importData(raw: unknown): { materials: number; profiles: number; errors: string[] } {
    const f = raw as Partial<ExportFile>
    if (!f || f.format !== 'atelierlaser-materials' || f.version !== 1 || !Array.isArray(f.materials)) throw new ValidationError("Ce fichier n'est pas un export de profils Atelier Laser.")
    const errors: string[] = []
    let materials = 0
    let profiles = 0
    this.d.transaction(() => {
      for (const m of f.materials!) {
        try {
          const mi = validateMaterial(m)
          const prepared = (m.thicknesses ?? []).map((t) => ({ mm: validThickness(t.mm), profiles: t.profiles.map(validateProfile) }))
          const existing = this.d.get<{ id: number }>('SELECT id FROM materials WHERE name=? AND category=?', mi.name, mi.category)
          const mid = existing?.id ?? this.createMaterial(mi)
          if (!existing) materials++
          for (const t of prepared) {
            const tid = this.d.get<{ id: number }>('SELECT id FROM material_thicknesses WHERE material_id=? AND thickness_mm=?', mid, t.mm)?.id ?? this.addThickness(mid, t.mm)
            for (const p of t.profiles) {
              this.createProfile(tid, p)
              profiles++
            }
          }
        } catch (e) {
          errors.push(`${String((m as { name?: unknown })?.name ?? '?')} : ${e instanceof Error ? e.message : 'invalide'}`)
        }
      }
    })
    return { materials, profiles, errors }
  }

  private friendly(e: unknown, msg: string): Error {
    return e instanceof Error && /UNIQUE/i.test(e.message) ? new ValidationError(msg) : (e as Error)
  }
}
