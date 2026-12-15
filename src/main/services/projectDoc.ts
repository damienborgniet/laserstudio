import { createHash } from 'node:crypto'
import { PROJECT_FORMAT, type ProjectDoc, type ProjectElementDoc, type SvgTemplateInput } from '../../shared/projects'
import { validateProfile, ValidationError } from './MaterialService'
import { MAX_SOURCE_BYTES, MAX_SOURCE_SIDE, normalizeImageSettings, PNG_DATA_URL, type ImageAsset } from '../../shared/image'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const MAX_ELEMENTS = 1000
const MAX_MARKUP = 5 * 1024 * 1024
export const MAX_DOC_BYTES = 64 * 1024 * 1024
/** Contenu actif ou externe interdit dans un SVG (le renderer le nettoie aussi : double barrière). */
const DANGEROUS_SVG = /<\s*(script|foreignObject|iframe|object|embed|image|audio|video|animate|set)\b|\son[a-z]+\s*=|javascript:|@import|url\s*\(\s*['"]?\s*(https?:|data:|\/\/)/i

const fail = (msg: string): never => {
  throw new ValidationError(msg)
}
const num = (v: unknown, min: number, max: number, label: string): number => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) return fail(`${label} : valeur invalide.`)
  return v
}
const str = (v: unknown, max: number, label: string, required = true): string => {
  if (typeof v !== 'string' || (required && !v.trim()) || v.length > max) return fail(`${label} : texte invalide.`)
  return v
}
const iso = (v: unknown, label: string): string => {
  const s = str(v, 40, label)
  if (Number.isNaN(Date.parse(s))) fail(`${label} : date invalide.`)
  return s
}

export function checkMarkup(markup: unknown, label: string): string {
  const m = str(markup, MAX_MARKUP, label)
  if (DANGEROUS_SVG.test(m)) fail(`${label} : le SVG contient du contenu actif ou externe, refusé.`)
  return m
}

function viewBox(v: unknown, label: string): { x: number; y: number; w: number; h: number } {
  const b = v as { x?: unknown; y?: unknown; w?: unknown; h?: unknown } | null
  if (!b) return fail(`${label} : viewBox manquante.`)
  return { x: num(b.x, -1e7, 1e7, label), y: num(b.y, -1e7, 1e7, label), w: num(b.w, 1e-6, 1e7, label), h: num(b.h, 1e-6, 1e7, label) }
}

/** Valide une photo : PNG en data URL de taille bornée, dimensions cohérentes, réglages ramenés dans leurs limites. */
export function checkImage(raw: unknown, label: string): ImageAsset {
  const a = raw as Partial<ImageAsset> | null
  const src = a?.source
  if (!a || !src || typeof src !== 'object') return fail(`${label} : image manquante.`)
  const url = str(src.dataUrl, Math.ceil((MAX_SOURCE_BYTES * 4) / 3) + 64, `${label} : image`)
  if (!PNG_DATA_URL.test(url)) fail(`${label} : l'image doit être un PNG intégré.`)
  return {
    source: {
      dataUrl: url,
      widthPx: Math.round(num(src.widthPx, 1, MAX_SOURCE_SIDE, `${label} : largeur de l'image`)),
      heightPx: Math.round(num(src.heightPx, 1, MAX_SOURCE_SIDE, `${label} : hauteur de l'image`)),
      fileName: str(src.fileName ?? '', 200, `${label} : nom du fichier`, false)
    },
    settings: normalizeImageSettings(a.settings)
  }
}

function element(raw: unknown): ProjectElementDoc {
  const e = raw as Partial<ProjectElementDoc> | null
  if (!e || typeof e !== 'object') return fail('Élément invalide.')
  const name = str(e.name, 200, 'Nom d’élément')
  return {
    id: str(e.id, 80, 'Identifiant d’élément'),
    name,
    markup: checkMarkup(e.markup, `« ${name} »`),
    viewBox: viewBox(e.viewBox, `« ${name} »`),
    x: num(e.x, -1e5, 1e5, 'x'), y: num(e.y, -1e5, 1e5, 'y'),
    w: num(e.w, 0.01, 1e5, 'largeur'), h: num(e.h, 0.01, 1e5, 'hauteur'),
    rotation: num(e.rotation, -3600, 3600, 'rotation'),
    operation: e.image ? 'engrave' : e.operation === 'engrave' ? 'engrave' : 'cut',
    visible: Boolean(e.visible),
    ...(e.image ? { image: checkImage(e.image, `« ${name} »`) } : {})
  }
}

/** Valide et reconstruit un document : aucune clé inconnue ne survit. */
export function validateDoc(raw: unknown): ProjectDoc {
  const d = raw as Partial<ProjectDoc> | null
  if (!d || typeof d !== 'object' || d.format !== PROJECT_FORMAT) return fail("Ce fichier n'est pas un projet Laser Studio.")
  if (d.version !== 1) return fail('Version de projet non prise en charge : mettez Laser Studio à jour.')
  if (typeof d.uuid !== 'string' || !UUID_RE.test(d.uuid)) return fail('Identifiant de projet invalide.')
  if (!Array.isArray(d.elements) || d.elements.length > MAX_ELEMENTS) return fail(`Un projet contient au plus ${MAX_ELEMENTS} éléments.`)
  const sh = d.sheet, mc = d.machine
  if (!sh || !mc) return fail('Plaque ou machine manquante.')
  const ids = new Set<string>()
  const elements = d.elements.map(element)
  for (const e of elements) {
    if (ids.has(e.id)) fail('Identifiants d’éléments en double.')
    ids.add(e.id)
  }
  let material: ProjectDoc['material'] = null
  if (d.material) {
    const m = d.material
    const p = validateProfile({ name: m.profile?.name, source: m.profile?.source, notes: m.profile?.notes, engraving: m.profile?.engraving, cutting: m.profile?.cutting } as never)
    material = { materialName: str(m.materialName, 80, 'Matériau'), thicknessMm: num(m.thicknessMm, 0.01, 100, 'Épaisseur'), profile: { ...p, id: 0, favorite: false } }
  }
  return {
    format: PROJECT_FORMAT, version: 1,
    uuid: d.uuid.toLowerCase(),
    name: str(d.name, 120, 'Nom du projet').trim(),
    createdAt: iso(d.createdAt, 'Date de création'),
    modifiedAt: iso(d.modifiedAt, 'Date de modification'),
    revision: num(d.revision, 0, 1e9, 'Révision'),
    sheet: { width: num(sh.width, 1, 5000, 'Largeur de plaque'), height: num(sh.height, 1, 5000, 'Hauteur de plaque'), margin: num(sh.margin, 0, 1000, 'Marge'), spacing: num(sh.spacing, 0, 1000, 'Espacement') },
    machine: { width: num(mc.width, 1, 5000, 'Largeur machine'), height: num(mc.height, 1, 5000, 'Hauteur machine') },
    material,
    elements
  }
}

export function validateTemplate(raw: unknown): SvgTemplateInput {
  const t = raw as Partial<SvgTemplateInput> | null
  if (!t || typeof t !== 'object') return fail('Modèle invalide.')
  const name = str(t.name, 120, 'Nom du modèle').trim()
  return { name, markup: checkMarkup(t.markup, `« ${name} »`), viewBox: viewBox(t.viewBox, `« ${name} »`), widthMm: num(t.widthMm, 0.01, 5000, 'Largeur'), heightMm: num(t.heightMm, 0.01, 5000, 'Hauteur') }
}

/** Empreinte du contenu (hors révision, dates et uuid) : deux postes qui voient la même empreinte ont le même travail. */
export function contentHash(d: ProjectDoc): string {
  return createHash('sha256').update(JSON.stringify({ n: d.name, s: d.sheet, m: d.machine, p: d.material, e: d.elements })).digest('hex')
}
