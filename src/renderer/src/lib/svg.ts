/**
 * Importation SVG : validation, nettoyage et conversion en millimètres.
 * Les dimensions physiques sont conservées (96 px = 1 pouce = 25,4 mm, convention SVG/CSS).
 */
export const PX_TO_MM = 25.4 / 96

const UNIT_TO_MM: Record<string, number> = {
  mm: 1,
  cm: 10,
  in: 25.4,
  pt: 25.4 / 72,
  pc: 25.4 / 6,
  px: PX_TO_MM,
  '': PX_TO_MM
}

/** Convertit une longueur SVG (« 72mm », « 2in », « 100 ») en millimètres, ou null si inexploitable. */
export function parseLengthMm(value: string | null | undefined): number | null {
  if (!value) return null
  const m = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([a-z%]*)\s*$/i.exec(value)
  if (!m) return null
  const unit = m[2].toLowerCase()
  if (!(unit in UNIT_TO_MM)) return null
  const n = parseFloat(m[1]) * UNIT_TO_MM[unit]
  return Number.isFinite(n) && n > 0 ? n : null
}

export interface ParsedSvg {
  name: string
  /** Contenu interne du SVG, nettoyé. */
  markup: string
  viewBox: { x: number; y: number; w: number; h: number }
  /** Dimensions réelles en mm. */
  widthMm: number
  heightMm: number
}

export class SvgImportError extends Error {}

const FORBIDDEN_TAGS = ['script', 'foreignObject', 'image', 'iframe', 'object', 'embed', 'audio', 'video', 'animate', 'set', 'animateTransform']

function sanitize(root: Element): void {
  for (const tag of FORBIDDEN_TAGS) root.querySelectorAll(tag).forEach((n) => n.remove())
  const all = [root, ...Array.from(root.querySelectorAll('*'))]
  for (const el of all) {
    for (const attr of Array.from(el.attributes)) {
      const n = attr.name.toLowerCase()
      const v = attr.value.trim().toLowerCase()
      if (n.startsWith('on')) el.removeAttribute(attr.name)
      else if ((n === 'href' || n === 'xlink:href') && !v.startsWith('#')) el.removeAttribute(attr.name)
      else if (n === 'style' && /url\s*\(|@import|expression/.test(v)) el.removeAttribute(attr.name)
    }
  }
  root.querySelectorAll('style').forEach((s) => {
    if (/@import|url\s*\(\s*['"]?\s*(https?:|data:|\/\/)/i.test(s.textContent ?? '')) s.remove()
  })
}

function parseViewBox(raw: string | null): { x: number; y: number; w: number; h: number } | null {
  if (!raw) return null
  const p = raw.trim().split(/[\s,]+/).map(Number)
  if (p.length !== 4 || p.some((n) => !Number.isFinite(n)) || p[2] <= 0 || p[3] <= 0) return null
  return { x: p[0], y: p[1], w: p[2], h: p[3] }
}

/** Parse et valide un fichier SVG. Lève SvgImportError avec un message compréhensible. */
export function parseSvg(name: string, text: string): ParsedSvg {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
  if (doc.querySelector('parsererror')) throw new SvgImportError(`« ${name} » n'est pas un SVG valide.`)
  const root = doc.documentElement
  if (!root || root.localName !== 'svg') throw new SvgImportError(`« ${name} » ne contient pas de balise <svg>.`)

  sanitize(root)

  const wAttr = parseLengthMm(root.getAttribute('width'))
  const hAttr = parseLengthMm(root.getAttribute('height'))
  let vb = parseViewBox(root.getAttribute('viewBox'))
  if (!vb) {
    if (wAttr === null || hAttr === null)
      throw new SvgImportError(`« ${name} » n'a ni viewBox ni largeur/hauteur exploitables : dimensions inconnues.`)
    vb = { x: 0, y: 0, w: wAttr / PX_TO_MM, h: hAttr / PX_TO_MM }
  }

  // mm par unité utilisateur
  let mmPerUnit: number
  if (wAttr !== null) mmPerUnit = wAttr / vb.w
  else if (hAttr !== null) mmPerUnit = hAttr / vb.h
  else mmPerUnit = PX_TO_MM

  const markup = root.innerHTML
  if (!markup.trim()) throw new SvgImportError(`« ${name} » est vide.`)

  // Resserre la boîte sur le dessin réel (comme dans un logiciel de découpe) quand le navigateur sait la mesurer.
  const tight = measureContentBox(root.namespaceURI ?? 'http://www.w3.org/2000/svg', markup)
  if (tight) vb = tight

  const widthMm = vb.w * mmPerUnit
  const heightMm = vb.h * mmPerUnit
  if (!(widthMm > 0.01) || !(heightMm > 0.01)) throw new SvgImportError(`« ${name} » a des dimensions nulles.`)
  if (widthMm > 5000 || heightMm > 5000) throw new SvgImportError(`« ${name} » est démesuré (${Math.round(widthMm)} mm).`)
  return { name, markup, viewBox: vb, widthMm, heightMm }
}

function measureContentBox(ns: string, markup: string): { x: number; y: number; w: number; h: number } | null {
  try {
    const svg = document.createElementNS(ns, 'svg')
    svg.setAttribute('style', 'position:absolute;left:-99999px;top:0;width:10px;height:10px;visibility:hidden')
    svg.innerHTML = `<g>${markup}</g>`
    document.body.appendChild(svg)
    const b = (svg.firstElementChild as SVGGraphicsElement).getBBox()
    svg.remove()
    if (b.width > 0 && b.height > 0) return { x: b.x, y: b.y, w: b.width, h: b.height }
  } catch {
    /* getBBox indisponible (tests) : on garde le viewBox */
  }
  return null
}

/** Re-nettoie un contenu SVG déjà extrait (projets et modèles rouverts depuis un fichier). */
export function sanitizeMarkup(markup: string): string {
  const doc = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${markup}</svg>`, "image/svg+xml")
  if (doc.querySelector("parsererror")) throw new SvgImportError("SVG de projet illisible.")
  sanitize(doc.documentElement)
  return doc.documentElement.innerHTML
}
