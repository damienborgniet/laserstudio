/**
 * Extraction des contours d'un SVG en polygones (sans dépendre de getBBox/getPointAtLength, donc testable).
 * Les courbes sont aplaties avec une tolérance donnée ; le polygone reste à moins de `tol` unités du tracé.
 */
export type Pt = [number, number]
export interface Outline {
  /** Contours fermés (la surface qu'ils entourent est occupée). */
  rings: Pt[][]
  /** Tracés ouverts (lignes) : seule leur trace compte. */
  open: Pt[][]
  /** Vrai si un élément non géré (use, texte, image) a été ignoré. */
  skipped: boolean
}

type Matrix = [number, number, number, number, number, number]
const I: Matrix = [1, 0, 0, 1, 0, 0]
const mul = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]
]
const apply = (m: Matrix, x: number, y: number): Pt => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]

export function parseTransform(s: string | null): Matrix {
  let m = I
  if (!s) return m
  const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g
  let r: RegExpExecArray | null
  while ((r = re.exec(s))) {
    const a = r[2].split(/[\s,]+/).filter(Boolean).map(Number)
    if (a.some((v) => !Number.isFinite(v))) continue
    const rad = (d: number): number => (d * Math.PI) / 180
    let t: Matrix = I
    switch (r[1]) {
      case 'matrix': if (a.length === 6) t = a as Matrix; break
      case 'translate': t = [1, 0, 0, 1, a[0] ?? 0, a[1] ?? 0]; break
      case 'scale': t = [a[0] ?? 1, 0, 0, a[1] ?? a[0] ?? 1, 0, 0]; break
      case 'rotate': {
        const c = Math.cos(rad(a[0] ?? 0)), sn = Math.sin(rad(a[0] ?? 0))
        const rot: Matrix = [c, sn, -sn, c, 0, 0]
        t = a.length >= 3 ? mul(mul([1, 0, 0, 1, a[1], a[2]], rot), [1, 0, 0, 1, -a[1], -a[2]]) : rot
        break
      }
      case 'skewX': t = [1, 0, Math.tan(rad(a[0] ?? 0)), 1, 0, 0]; break
      case 'skewY': t = [1, Math.tan(rad(a[0] ?? 0)), 0, 1, 0, 0]; break
    }
    m = mul(m, t)
  }
  return m
}

const SKIP = new Set(['defs', 'clippath', 'mask', 'symbol', 'style', 'title', 'desc', 'metadata', 'marker', 'pattern', 'lineargradient', 'radialgradient', 'filter'])
const UNSUPPORTED = new Set(['use', 'text', 'image', 'foreignobject'])

class Scanner {
  i = 0
  constructor(private readonly s: string) {}
  ws(): void {
    while (this.i < this.s.length && /[\s,]/.test(this.s[this.i])) this.i++
  }
  eof(): boolean {
    this.ws()
    return this.i >= this.s.length
  }
  peekCmd(): string | null {
    this.ws()
    const c = this.s[this.i]
    return c && /[a-zA-Z]/.test(c) ? c : null
  }
  take(): string {
    return this.s[this.i++]
  }
  num(): number {
    this.ws()
    const m = /^[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/.exec(this.s.slice(this.i))
    if (!m) throw new Error('nombre attendu')
    this.i += m[0].length
    return parseFloat(m[0])
  }
  flag(): number {
    this.ws()
    const c = this.s[this.i++]
    if (c !== '0' && c !== '1') throw new Error('drapeau attendu')
    return c === '1' ? 1 : 0
  }
}

function arcPoints(x1: number, y1: number, rx: number, ry: number, phiDeg: number, fa: number, fs: number, x2: number, y2: number, tol: number): Pt[] {
  if (rx === 0 || ry === 0 || (x1 === x2 && y1 === y2)) return [[x2, y2]]
  rx = Math.abs(rx); ry = Math.abs(ry)
  const phi = (phiDeg * Math.PI) / 180, cp = Math.cos(phi), sp = Math.sin(phi)
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2
  const x1p = cp * dx + sp * dy, y1p = -sp * dx + cp * dy
  const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry)
  if (lam > 1) { const k = Math.sqrt(lam); rx *= k; ry *= k }
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p
  const co = (fa === fs ? -1 : 1) * Math.sqrt(Math.max(0, num / den))
  const cxp = (co * rx * y1p) / ry, cyp = (-co * ry * x1p) / rx
  const cx = cp * cxp - sp * cyp + (x1 + x2) / 2, cy = sp * cxp + cp * cyp + (y1 + y2) / 2
  const ang = (ux: number, uy: number, vx: number, vy: number): number => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
  const th1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry)
  let dth = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry)
  if (!fs && dth > 0) dth -= 2 * Math.PI
  else if (fs && dth < 0) dth += 2 * Math.PI
  const r = Math.max(rx, ry)
  const step = 2 * Math.acos(Math.max(0, Math.min(1, 1 - tol / r)))
  const n = Math.max(2, Math.min(720, Math.ceil(Math.abs(dth) / Math.max(step, 0.01))))
  const out: Pt[] = []
  for (let k = 1; k <= n; k++) {
    const t = th1 + (dth * k) / n
    out.push([cp * rx * Math.cos(t) - sp * ry * Math.sin(t) + cx, sp * rx * Math.cos(t) + cp * ry * Math.sin(t) + cy])
  }
  out[out.length - 1] = [x2, y2]
  return out
}

function bez(p: Pt[], tol: number): Pt[] {
  const m = p.length === 4
    ? Math.max(Math.hypot(p[0][0] - 2 * p[1][0] + p[2][0], p[0][1] - 2 * p[1][1] + p[2][1]), Math.hypot(p[1][0] - 2 * p[2][0] + p[3][0], p[1][1] - 2 * p[2][1] + p[3][1]))
    : Math.hypot(p[0][0] - 2 * p[1][0] + p[2][0], p[0][1] - 2 * p[1][1] + p[2][1])
  const n = Math.max(4, Math.min(500, Math.ceil(Math.sqrt((p.length === 4 ? 0.75 : 0.5) * m / tol))))
  const out: Pt[] = []
  for (let k = 1; k <= n; k++) {
    const t = k / n, u = 1 - t
    if (p.length === 4) out.push([u * u * u * p[0][0] + 3 * u * u * t * p[1][0] + 3 * u * t * t * p[2][0] + t * t * t * p[3][0], u * u * u * p[0][1] + 3 * u * u * t * p[1][1] + 3 * u * t * t * p[2][1] + t * t * t * p[3][1]])
    else out.push([u * u * p[0][0] + 2 * u * t * p[1][0] + t * t * p[2][0], u * u * p[0][1] + 2 * u * t * p[1][1] + t * t * p[2][1]])
  }
  return out
}

/** Aplatit l'attribut `d` en sous-chemins ({ pts, closed }). Une erreur de syntaxe garde ce qui a été lu. */
export function flattenPath(d: string, tol: number): Array<{ pts: Pt[]; closed: boolean }> {
  const subs: Array<{ pts: Pt[]; closed: boolean }> = []
  let cur: Pt[] = []
  let x = 0, y = 0, sx = 0, sy = 0
  let lastC: Pt | null = null, lastQ: Pt | null = null
  const flush = (closed: boolean): void => {
    if (cur.length > 1) subs.push({ pts: cur, closed })
    cur = []
  }
  const sc = new Scanner(d)
  let cmd = ''
  try {
    while (!sc.eof()) {
      const c = sc.peekCmd()
      if (c) { cmd = sc.take() } else if (!cmd) break
      const rel = cmd === cmd.toLowerCase()
      const C = cmd.toUpperCase()
      const ox = rel ? x : 0, oy = rel ? y : 0
      let nlastC: Pt | null = null, nlastQ: Pt | null = null
      switch (C) {
        case 'M': {
          flush(false)
          x = sc.num() + ox; y = sc.num() + oy; sx = x; sy = y; cur = [[x, y]]
          cmd = rel ? 'l' : 'L'
          break
        }
        case 'L': { x = sc.num() + ox; y = sc.num() + oy; cur.push([x, y]); break }
        case 'H': { x = sc.num() + ox; cur.push([x, y]); break }
        case 'V': { y = sc.num() + oy; cur.push([x, y]); break }
        case 'C': {
          const p1: Pt = [sc.num() + ox, sc.num() + oy], p2: Pt = [sc.num() + ox, sc.num() + oy], p3: Pt = [sc.num() + ox, sc.num() + oy]
          cur.push(...bez([[x, y], p1, p2, p3], tol)); nlastC = p2; x = p3[0]; y = p3[1]; break
        }
        case 'S': {
          const p1: Pt = lastC ? [2 * x - lastC[0], 2 * y - lastC[1]] : [x, y]
          const p2: Pt = [sc.num() + ox, sc.num() + oy], p3: Pt = [sc.num() + ox, sc.num() + oy]
          cur.push(...bez([[x, y], p1, p2, p3], tol)); nlastC = p2; x = p3[0]; y = p3[1]; break
        }
        case 'Q': {
          const p1: Pt = [sc.num() + ox, sc.num() + oy], p2: Pt = [sc.num() + ox, sc.num() + oy]
          cur.push(...bez([[x, y], p1, p2], tol)); nlastQ = p1; x = p2[0]; y = p2[1]; break
        }
        case 'T': {
          const p1: Pt = lastQ ? [2 * x - lastQ[0], 2 * y - lastQ[1]] : [x, y]
          const p2: Pt = [sc.num() + ox, sc.num() + oy]
          cur.push(...bez([[x, y], p1, p2], tol)); nlastQ = p1; x = p2[0]; y = p2[1]; break
        }
        case 'A': {
          const rx = sc.num(), ry = sc.num(), rot = sc.num(), fa = sc.flag(), fs = sc.flag()
          const ex = sc.num() + ox, ey = sc.num() + oy
          cur.push(...arcPoints(x, y, rx, ry, rot, fa, fs, ex, ey, tol)); x = ex; y = ey; break
        }
        case 'Z': {
          if (cur.length) { cur.push([sx, sy]); flush(true) }
          x = sx; y = sy; cur = [[x, y]]
          break
        }
        default: throw new Error('commande inconnue')
      }
      lastC = nlastC; lastQ = nlastQ
    }
  } catch {
    /* chemin tronqué : on garde la partie valide */
  }
  flush(false)
  return subs
}

const attr = (e: Element, n: string): number => {
  const v = parseFloat(e.getAttribute(n) ?? '')
  return Number.isFinite(v) ? v : 0
}

function ellipse(cx: number, cy: number, rx: number, ry: number, tol: number): Pt[] {
  const r = Math.max(rx, ry)
  const n = Math.max(12, Math.min(720, Math.ceil(Math.PI / Math.acos(Math.max(0, Math.min(1, 1 - tol / r))))))
  return Array.from({ length: n }, (_, k) => [cx + rx * Math.cos((2 * Math.PI * k) / n), cy + ry * Math.sin((2 * Math.PI * k) / n)] as Pt)
}

/** Contours d'un contenu SVG (les enfants du <svg>), en unités utilisateur, transformations appliquées. */
export function extractOutline(markup: string, tol: number): Outline {
  const out: Outline = { rings: [], open: [], skipped: false }
  const doc = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${markup}</svg>`, 'image/svg+xml')
  if (doc.querySelector('parsererror')) return { ...out, skipped: true }
  const addRing = (m: Matrix, pts: Pt[]): void => {
    if (pts.length >= 3) out.rings.push(pts.map(([px, py]) => apply(m, px, py)))
  }
  const addOpen = (m: Matrix, pts: Pt[]): void => {
    if (pts.length >= 2) out.open.push(pts.map(([px, py]) => apply(m, px, py)))
  }
  const walk = (el: Element, parent: Matrix): void => {
    const name = el.localName.toLowerCase()
    if (SKIP.has(name)) return
    if (el.getAttribute('display') === 'none' || /display\s*:\s*none/.test(el.getAttribute('style') ?? '')) return
    if (UNSUPPORTED.has(name)) { out.skipped = true; return }
    const m = mul(parent, parseTransform(el.getAttribute('transform')))
    switch (name) {
      case 'g': case 'a': case 'svg': case 'switch':
        for (const ch of Array.from(el.children)) walk(ch, m)
        return
      case 'rect': {
        const x = attr(el, 'x'), y = attr(el, 'y'), w = attr(el, 'width'), h = attr(el, 'height')
        if (w > 0 && h > 0) addRing(m, [[x, y], [x + w, y], [x + w, y + h], [x, y + h]])
        return
      }
      case 'circle': { const r = attr(el, 'r'); if (r > 0) addRing(m, ellipse(attr(el, 'cx'), attr(el, 'cy'), r, r, tol)); return }
      case 'ellipse': { const rx = attr(el, 'rx'), ry = attr(el, 'ry'); if (rx > 0 && ry > 0) addRing(m, ellipse(attr(el, 'cx'), attr(el, 'cy'), rx, ry, tol)); return }
      case 'line': addOpen(m, [[attr(el, 'x1'), attr(el, 'y1')], [attr(el, 'x2'), attr(el, 'y2')]]); return
      case 'polygon': case 'polyline': {
        const n = (el.getAttribute('points') ?? '').split(/[\s,]+/).filter(Boolean).map(Number)
        const pts: Pt[] = []
        for (let k = 0; k + 1 < n.length; k += 2) if (Number.isFinite(n[k]) && Number.isFinite(n[k + 1])) pts.push([n[k], n[k + 1]])
        if (name === 'polygon') addRing(m, pts); else addOpen(m, pts)
        return
      }
      case 'path': {
        for (const sp of flattenPath(el.getAttribute('d') ?? '', tol)) {
          const a = sp.pts[0], b = sp.pts[sp.pts.length - 1]
          const closed = sp.closed || (sp.pts.length >= 4 && Math.hypot(a[0] - b[0], a[1] - b[1]) < tol)
          if (closed) addRing(m, sp.pts); else addOpen(m, sp.pts)
        }
        return
      }
      default:
        for (const ch of Array.from(el.children)) walk(ch, m)
    }
  }
  for (const ch of Array.from(doc.documentElement.children)) walk(ch, I)
  return out
}
