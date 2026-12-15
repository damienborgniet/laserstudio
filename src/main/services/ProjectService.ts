import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { DatabaseService } from './DatabaseService'
import { ValidationError } from './MaterialService'
import { contentHash, validateDoc, validateTemplate, checkMarkup } from './projectDoc'
import { PROJECT_FORMAT, type ProjectDoc, type ProjectSummary, type RecoveryFile, type SaveResult, type SvgTemplate, type SvgTemplateInput, type SyncEntry } from '../../shared/projects'
import { buildThumbnail } from '../../shared/thumbnail'

interface ProjectRow {
  id: number; uuid: string; name: string; created_at: string; modified_at: string; revision: number
  thumbnail: string | null; sheet_width: number; sheet_height: number; margin: number; spacing: number
  material_snapshot: string | null; meta: string; content_hash: string; deleted_at: string | null
}
interface ElementRow { el_id: string; name: string; svg: string; view_box: string; x: number; y: number; w: number; h: number; rotation: number; operation: string; visible: number; image: string | null }

const now = (): string => new Date().toISOString()

/** Projets : stockage SQLite d'un document autonome, avec les métadonnées nécessaires à une synchronisation future. */
export class ProjectService {
  constructor(private readonly d: DatabaseService) {}

  private row(id: number): ProjectRow {
    const r = this.d.get<ProjectRow>('SELECT * FROM projects WHERE id=? AND deleted_at IS NULL', id)
    if (!r) throw new ValidationError('Projet introuvable (supprimé ?).')
    return r
  }

  list(): ProjectSummary[] {
    const fav = new Set(this.d.all<{ ref_id: number }>("SELECT ref_id FROM favorites WHERE kind='project'").map((r) => r.ref_id))
    const counts = new Map(this.d.all<{ project_id: number; n: number }>('SELECT project_id, COUNT(*) n FROM project_elements GROUP BY project_id').map((r) => [r.project_id, r.n]))
    return this.d.all<ProjectRow>('SELECT * FROM projects WHERE deleted_at IS NULL ORDER BY modified_at DESC').map((r) => {
      const mat = r.material_snapshot ? (JSON.parse(r.material_snapshot) as ProjectDoc['material']) : null
      return {
        id: r.id, uuid: r.uuid, name: r.name, createdAt: r.created_at, modifiedAt: r.modified_at, revision: r.revision,
        elementCount: counts.get(r.id) ?? 0,
        materialName: mat?.materialName ?? null, thicknessMm: mat?.thicknessMm ?? null, profileName: mat?.profile.name ?? null,
        sheet: { width: r.sheet_width, height: r.sheet_height },
        engraving: mat ? { power: mat.profile.engraving.power, speed: mat.profile.engraving.speed, passes: mat.profile.engraving.passes } : null,
        cutting: mat ? { power: mat.profile.cutting.power, speed: mat.profile.cutting.speed, passes: mat.profile.cutting.passes, airAssist: mat.profile.cutting.airAssist } : null,
        thumbnail: r.thumbnail, favorite: fav.has(r.id)
      }
    })
  }

  open(id: number): ProjectDoc & { id: number } {
    const r = this.row(id)
    const els = this.d.all<ElementRow>('SELECT * FROM project_elements WHERE project_id=? ORDER BY sort', id)
    const meta = JSON.parse(r.meta) as { machine?: ProjectDoc['machine'] }
    return {
      id, format: PROJECT_FORMAT, version: 1, uuid: r.uuid, name: r.name, createdAt: r.created_at, modifiedAt: r.modified_at, revision: r.revision,
      sheet: { width: r.sheet_width, height: r.sheet_height, margin: r.margin, spacing: r.spacing },
      machine: meta.machine ?? { width: 400, height: 415 },
      material: r.material_snapshot ? JSON.parse(r.material_snapshot) : null,
      elements: els.map((e) => ({ id: e.el_id, name: e.name, markup: e.svg, viewBox: JSON.parse(e.view_box), x: e.x, y: e.y, w: e.w, h: e.h, rotation: e.rotation, operation: e.operation === 'engrave' ? 'engrave' : 'cut', visible: !!e.visible, ...(e.image ? { image: JSON.parse(e.image) } : {}) }))
    }
  }

  /** Enregistre un projet. id = null : création ; sinon la révision du document doit être celle stockée. */
  save(raw: unknown, id: number | null): SaveResult {
    const doc = validateDoc(raw)
    return this.d.transaction(() => {
      if (id === null) {
        if (this.d.get('SELECT 1 FROM projects WHERE uuid=?', doc.uuid)) throw new ValidationError('Un projet avec cet identifiant existe déjà.')
        const created = this.d.run('INSERT INTO projects (name, uuid, revision, created_at, modified_at, sheet_width, sheet_height, margin, spacing) VALUES (?,?,0,?,?,?,?,?,?)', doc.name, doc.uuid, doc.createdAt, now(), doc.sheet.width, doc.sheet.height, doc.sheet.margin, doc.sheet.spacing)
        return this.write(created, doc)
      }
      const r = this.row(id)
      if (r.uuid !== doc.uuid) throw new ValidationError('Ce document ne correspond pas au projet enregistré.')
      if (r.revision !== doc.revision) throw new ValidationError('Ce projet a été modifié ailleurs depuis son ouverture. Enregistrez-le sous un autre nom pour ne rien perdre.')
      return this.write(id, doc)
    })
  }

  /** Écrit le contenu d'un projet existant (ligne déjà créée) et incrémente sa révision. */
  private write(id: number, doc: ProjectDoc): SaveResult {
    const modifiedAt = now()
    const rev = (this.d.get<{ revision: number }>('SELECT revision FROM projects WHERE id=?', id)?.revision ?? 0) + 1
    this.d.run(
      `UPDATE projects SET name=?, modified_at=?, revision=?, thumbnail=?, sheet_width=?, sheet_height=?, margin=?, spacing=?,
       material_snapshot=?, meta=?, content_hash=? WHERE id=?`,
      doc.name, modifiedAt, rev, buildThumbnail(doc.sheet, doc.elements), doc.sheet.width, doc.sheet.height, doc.sheet.margin, doc.sheet.spacing,
      doc.material ? JSON.stringify(doc.material) : null, JSON.stringify({ machine: doc.machine }), contentHash(doc), id
    )
    this.d.run('DELETE FROM project_elements WHERE project_id=?', id)
    doc.elements.forEach((e, i) =>
      this.d.run('INSERT INTO project_elements (project_id, el_id, name, svg, view_box, x, y, w, h, rotation, operation, visible, sort, image) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        id, e.id, e.name, e.markup, JSON.stringify(e.viewBox), e.x, e.y, e.w, e.h, e.rotation, e.operation, e.visible ? 1 : 0, i, e.image ? JSON.stringify(e.image) : null)
    )
    return { id, uuid: doc.uuid, revision: rev, modifiedAt }
  }

  rename(id: number, name: string): void {
    const doc = this.open(id)
    const n = String(name ?? '').trim()
    if (!n || n.length > 120) throw new ValidationError('Le nom du projet est obligatoire (120 caractères max).')
    this.d.transaction(() => this.write(id, { ...doc, name: n }))
  }

  /** Copie indépendante (nouvel uuid, révision repartant de zéro). */
  duplicate(id: number): number {
    const doc = this.open(id)
    const copy: ProjectDoc = { ...doc, uuid: randomUUID(), name: `${doc.name} (copie)`.slice(0, 120), createdAt: now(), revision: 0 }
    return this.save(copy, null).id
  }

  /** Suppression logique : la ligne reste comme pierre tombale pour qu'une synchronisation propage la suppression. */
  remove(id: number): void {
    const r = this.row(id)
    this.d.transaction(() => {
      this.d.run("DELETE FROM favorites WHERE kind='project' AND ref_id=?", id)
      this.d.run('DELETE FROM project_elements WHERE project_id=?', id)
      this.d.run('UPDATE projects SET deleted_at=?, modified_at=?, revision=?, thumbnail=NULL, material_snapshot=NULL WHERE id=?', now(), now(), r.revision + 1, id)
    })
  }

  toggleFavorite(id: number): void {
    this.row(id)
    if (this.d.get("SELECT 1 FROM favorites WHERE kind='project' AND ref_id=?", id)) this.d.run("DELETE FROM favorites WHERE kind='project' AND ref_id=?", id)
    else this.d.run("INSERT INTO favorites (kind, ref_id) VALUES ('project', ?)", id)
  }

  /** Importe un document externe : toujours une nouvelle copie locale (nouvel uuid si celui du fichier existe déjà). */
  importDocument(raw: unknown): { id: number; name: string } {
    const doc = validateDoc(raw)
    const exists = this.d.get('SELECT 1 FROM projects WHERE uuid=?', doc.uuid)
    const toSave: ProjectDoc = exists ? { ...doc, uuid: randomUUID(), name: `${doc.name} (importé)`.slice(0, 120), revision: 0 } : { ...doc, revision: 0 }
    return { id: this.save(toSave, null).id, name: toSave.name }
  }

  // ---------- Modèles SVG réutilisables ----------
  listTemplates(): SvgTemplate[] {
    return this.d.all<{ id: number; uuid: string; name: string; data: string; created_at: string }>("SELECT id, uuid, name, data, created_at FROM presets WHERE kind='svg-template' AND deleted_at IS NULL ORDER BY name").map((r) => {
      const t = JSON.parse(r.data) as Omit<SvgTemplateInput, 'name'>
      return { id: r.id, uuid: r.uuid, name: r.name, markup: t.markup, viewBox: t.viewBox, widthMm: t.widthMm, heightMm: t.heightMm, createdAt: r.created_at }
    })
  }

  saveTemplate(raw: unknown): number {
    const t = validateTemplate(raw)
    checkMarkup(t.markup, t.name)
    return this.d.run("INSERT INTO presets (kind, name, data, uuid, updated_at) VALUES ('svg-template', ?, ?, ?, ?)", t.name, JSON.stringify({ markup: t.markup, viewBox: t.viewBox, widthMm: t.widthMm, heightMm: t.heightMm }), randomUUID(), now())
  }

  renameTemplate(id: number, name: string): void {
    const n = String(name ?? '').trim()
    if (!n || n.length > 120) throw new ValidationError('Le nom du modèle est obligatoire (120 caractères max).')
    this.d.run("UPDATE presets SET name=?, updated_at=? WHERE id=? AND kind='svg-template' AND deleted_at IS NULL", n, now(), id)
  }

  deleteTemplate(id: number): void {
    this.d.run("UPDATE presets SET deleted_at=?, updated_at=?, data='{}' WHERE id=? AND kind='svg-template'", now(), now(), id)
  }

  /** État de synchronisation : ce qu'un fournisseur distant comparera (suppressions comprises). Pas encore branché. */
  syncState(): SyncEntry[] {
    const projects = this.d.all<ProjectRow>('SELECT * FROM projects WHERE uuid IS NOT NULL').map((r): SyncEntry => ({ kind: 'project', uuid: r.uuid, revision: r.revision, modifiedAt: r.modified_at, hash: r.content_hash, deleted: !!r.deleted_at }))
    const templates = this.d.all<{ uuid: string; updated_at: string; deleted_at: string | null; data: string }>("SELECT uuid, updated_at, deleted_at, data FROM presets WHERE kind='svg-template' AND uuid IS NOT NULL").map((r): SyncEntry => ({ kind: 'template', uuid: r.uuid, revision: 1, modifiedAt: r.updated_at, hash: String(r.data.length), deleted: !!r.deleted_at }))
    return [...projects, ...templates]
  }
}

/** Copie de récupération : écriture atomique (fichier temporaire puis renommage), jamais dans la base. */
export class RecoveryStore {
  constructor(private readonly path: string) {}

  write(r: RecoveryFile): void {
    const doc = validateDoc(r?.doc)
    mkdirSync(dirname(this.path), { recursive: true })
    const tmp = `${this.path}.tmp`
    writeFileSync(tmp, JSON.stringify({ savedAt: now(), projectId: typeof r.projectId === 'number' ? r.projectId : null, doc }), 'utf-8')
    renameSync(tmp, this.path)
  }

  read(): RecoveryFile | null {
    if (!existsSync(this.path)) return null
    try {
      const raw = JSON.parse(readFileSync(this.path, 'utf-8')) as RecoveryFile
      return { savedAt: String(raw.savedAt), projectId: typeof raw.projectId === 'number' ? raw.projectId : null, doc: validateDoc(raw.doc) }
    } catch {
      this.clear() // fichier illisible (coupure pendant l'écriture) : inutilisable, on l'écarte
      return null
    }
  }

  clear(): void {
    rmSync(this.path, { force: true })
    rmSync(`${this.path}.tmp`, { force: true })
  }
}
