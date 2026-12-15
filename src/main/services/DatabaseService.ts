import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { SEED } from './seed'
import { seedCreality22W } from './crealityProfiles'

type Migration = (db: DatabaseSync) => void

/** Migrations ordonnées : l'index + 1 est la valeur de PRAGMA user_version après application. */
const MIGRATIONS: Migration[] = [
  (db) =>
    db.exec(`
    CREATE TABLE materials (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL CHECK (category IN ('Bois','Plastiques','Autres')),
      manufacturer TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', builtin INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE (name, category));
    CREATE TABLE material_thicknesses (
      id INTEGER PRIMARY KEY, material_id INTEGER NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
      thickness_mm REAL NOT NULL CHECK (thickness_mm > 0), UNIQUE (material_id, thickness_mm));
    CREATE TABLE material_profiles (
      id INTEGER PRIMARY KEY, thickness_id INTEGER NOT NULL REFERENCES material_thicknesses(id) ON DELETE CASCADE,
      name TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'personal' CHECK (source IN ('personal','manufacturer','community')),
      notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE engraving_settings (
      profile_id INTEGER PRIMARY KEY REFERENCES material_profiles(id) ON DELETE CASCADE,
      power REAL NOT NULL CHECK (power BETWEEN 0 AND 100), speed REAL NOT NULL CHECK (speed >= 0),
      passes INTEGER NOT NULL CHECK (passes >= 1), line_interval REAL NOT NULL CHECK (line_interval > 0),
      mode TEXT NOT NULL CHECK (mode IN ('fill','line','image')));
    CREATE TABLE cutting_settings (
      profile_id INTEGER PRIMARY KEY REFERENCES material_profiles(id) ON DELETE CASCADE,
      power REAL NOT NULL CHECK (power BETWEEN 0 AND 100), speed REAL NOT NULL CHECK (speed >= 0),
      passes INTEGER NOT NULL CHECK (passes >= 1), air_assist INTEGER NOT NULL CHECK (air_assist IN (0,1)));
    CREATE TABLE favorites (
      kind TEXT NOT NULL CHECK (kind IN ('material','profile','project','template')), ref_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (kind, ref_id));
    CREATE TABLE projects (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      modified_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, thumbnail BLOB, sheet_width REAL, sheet_height REAL,
      margin REAL, spacing REAL, profile_id INTEGER REFERENCES material_profiles(id) ON DELETE SET NULL);
    CREATE TABLE project_elements (
      id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      name TEXT NOT NULL, svg TEXT NOT NULL, x REAL NOT NULL, y REAL NOT NULL, w REAL NOT NULL, h REAL NOT NULL,
      rotation REAL NOT NULL DEFAULT 0, operation TEXT NOT NULL DEFAULT 'cut', visible INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE machine_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE camera_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE camera_calibrations (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE presets (
      id INTEGER PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, data TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
  `),
  // Catalogue de départ : noms et catégories uniquement, AUCUN réglage inventé.
  (db) => {
    const ins = db.prepare('INSERT INTO materials (name, category, notes, builtin) VALUES (?, ?, ?, 1)')
    for (const m of SEED) ins.run(m.name, m.category, m.notes ?? '')
  },
  // Profils fabricant Creality Falcon2 22W (wiki officiel), source « manufacturer ».
  (db) => seedCreality22W(db),
  // Phase 5 : projets prêts pour la synchronisation (uuid, révision, pierre tombale, empreinte).
  (db) =>
    db.exec(`
    ALTER TABLE projects ADD COLUMN uuid TEXT;
    ALTER TABLE projects ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE projects ADD COLUMN deleted_at TEXT;
    ALTER TABLE projects ADD COLUMN material_snapshot TEXT;
    ALTER TABLE projects ADD COLUMN meta TEXT NOT NULL DEFAULT '{}';
    ALTER TABLE projects ADD COLUMN content_hash TEXT NOT NULL DEFAULT '';
    CREATE UNIQUE INDEX idx_projects_uuid ON projects(uuid);
    ALTER TABLE project_elements ADD COLUMN el_id TEXT NOT NULL DEFAULT '';
    ALTER TABLE project_elements ADD COLUMN view_box TEXT NOT NULL DEFAULT '{}';
    ALTER TABLE project_elements ADD COLUMN sort INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE presets ADD COLUMN uuid TEXT;
    ALTER TABLE presets ADD COLUMN updated_at TEXT;
    ALTER TABLE presets ADD COLUMN deleted_at TEXT;
    CREATE UNIQUE INDEX idx_presets_uuid ON presets(uuid);
  `),
  // Photos à graver : image source et réglages de trame, en JSON (NULL pour un élément vectoriel).
  (db) => db.exec('ALTER TABLE project_elements ADD COLUMN image TEXT;')
]

export class DatabaseService {
  readonly db: DatabaseSync
  readonly path: string

  constructor(path: string) {
    this.path = path
    mkdirSync(dirname(path), { recursive: true })
    const existed = existsSync(path)
    const before = existed ? this.peekVersion(path) : 0
    if (existed && before < MIGRATIONS.length) this.snapshot(`pre-migration-v${before}`)
    this.db = new DatabaseSync(path)
    this.db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;')
    this.migrate()
  }

  private peekVersion(path: string): number {
    const d = new DatabaseSync(path)
    try {
      return (d.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
    } finally {
      d.close()
    }
  }

  private migrate(): void {
    let v = (this.db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
    if (v > MIGRATIONS.length) throw new Error(`Base de données plus récente (v${v}) que l'application (v${MIGRATIONS.length}).`)
    while (v < MIGRATIONS.length) {
      this.transaction(() => {
        MIGRATIONS[v](this.db)
        this.db.exec(`PRAGMA user_version = ${v + 1}`)
      })
      v++
    }
  }

  private depth = 0

  /** Transaction ré-entrante : l'appel le plus externe commence/valide, les appels imbriqués rejoignent la transaction. */
  transaction<T>(fn: () => T): T {
    if (this.depth > 0) return fn()
    this.db.exec('BEGIN')
    this.depth++
    try {
      const r = fn()
      this.db.exec('COMMIT')
      return r
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    } finally {
      this.depth--
    }
  }

  all<T>(sql: string, ...p: SQLInputValue[]): T[] {
    return this.db.prepare(sql).all(...p) as T[]
  }
  get<T>(sql: string, ...p: SQLInputValue[]): T | undefined {
    return this.db.prepare(sql).get(...p) as T | undefined
  }
  run(sql: string, ...p: SQLInputValue[]): number {
    return Number(this.db.prepare(sql).run(...p).lastInsertRowid)
  }

  /** Copie cohérente de la base vers `dest` (VACUUM INTO). */
  backupTo(dest: string): void {
    this.db.prepare('VACUUM INTO ?').run(dest)
  }

  /** Sauvegarde automatique datée dans le dossier backups/, 10 conservées. */
  private snapshot(tag: string): void {
    const dir = join(dirname(this.path), 'backups')
    mkdirSync(dir, { recursive: true })
    copyFileSync(this.path, join(dir, `${Date.now()}-${tag}.sqlite`))
    const files = readdirSync(dir).sort()
    for (const f of files.slice(0, Math.max(0, files.length - 10))) rmSync(join(dir, f), { force: true })
  }

  close(): void {
    this.db.close()
  }
}
