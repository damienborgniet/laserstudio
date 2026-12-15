import type { BoxParams, BoxResult } from '@shared/boxes'
import { polygonToPath } from '@shared/boxes'

const FILL = '#262E39', CUT = '#12D6C5', SLIT = '#F28A35', INK = '#9BA6B5'

/** Range les pièces en lignes de largeur maximale `rowW` ; renvoie les positions et l'encombrement. */
function shelf(pieces: BoxResult['panels'], rowW: number, gap: number, label: number): { at: Array<{ x: number; y: number }>; w: number; h: number } {
  const at: Array<{ x: number; y: number }> = []
  let x = 0, y = 0, rowH = 0, maxX = 0
  for (const p of pieces) {
    if (x > 0 && x + p.bbox.w > rowW) { x = 0; y += rowH + gap + label; rowH = 0 }
    at.push({ x, y: y + label })
    x += p.bbox.w + gap
    rowH = Math.max(rowH, p.bbox.h)
    maxX = Math.max(maxX, x - gap)
  }
  return { at, w: maxX, h: y + label + rowH }
}

/** Pièces à plat (aperçu seulement : le placement réel sur la plaque se fait par l'imbrication). La disposition remplit au mieux la zone d'aperçu. */
export function FlatPreview({ result }: { result: BoxResult }): JSX.Element {
  const pieces = result.panels
  const gap = 6
  const AREA = 1.7 // rapport largeur / hauteur approximatif de la zone d'aperçu
  const maxW = Math.max(...pieces.map((p) => p.bbox.w))
  const widths: number[] = []
  let acc = 0
  for (const p of pieces) { acc += p.bbox.w + gap; widths.push(acc - gap) }
  let best = { w: 1, h: 1, at: [] as Array<{ x: number; y: number }>, score: -1, label: 6 }
  for (const rowW of new Set([maxW, ...widths.filter((w) => w >= maxW)])) {
    const label = Math.max(5, rowW / 38)
    const r = shelf(pieces, rowW, gap, label)
    const score = Math.min(AREA / r.w, 1 / r.h) // échelle d'affichage obtenue
    if (score > best.score) best = { ...r, score, label }
  }
  const fs = best.label * 0.62
  const sw = Math.max(0.3, best.w / 900)
  return (
    <svg viewBox={`-3 -2 ${best.w + 6} ${best.h + 4}`} className="h-full w-full" role="img" aria-label="Pièces de la boîte à plat">
      {pieces.map((p, i) => (
        <g key={p.id} transform={`translate(${best.at[i].x} ${best.at[i].y})`}>
          <text x={0} y={-fs * 0.35} fontSize={fs} fill={INK}>{p.name} · {p.bbox.w.toFixed(1)} × {p.bbox.h.toFixed(1)} mm</text>
          <path d={polygonToPath(p.cut, p.bbox)} fill={FILL} stroke={CUT} strokeWidth={sw} strokeLinejoin="round" />
          {p.slits.map(([a, b], k) => (
            <line key={k} x1={a[0] - p.bbox.x} y1={p.bbox.y + p.bbox.h - a[1]} x2={b[0] - p.bbox.x} y2={p.bbox.y + p.bbox.h - b[1]} stroke={SLIT} strokeWidth={sw} strokeLinecap="round" />
          ))}
        </g>
      ))}
    </svg>
  )
}

/** Vue isométrique schématique de la boîte assemblée (volumes seulement, sans les doigts). */
export function IsoPreview({ result, params }: { result: BoxResult; params: BoxParams }): JSX.Element {
  const { w: W, d: D, h: H } = result.outside
  const t = params.thickness
  const c = Math.cos(Math.PI / 6), s = 0.5
  // y' = D - y : la face avant (y = 0) est celle qui regarde le spectateur
  const P = (x: number, y: number, z: number): [number, number] => [(x - (D - y)) * c, (x + (D - y)) * s - z]
  const poly = (pts: Array<[number, number, number]>): string => pts.map(([x, y, z]) => P(x, y, z).join(',')).join(' ')
  const all = [P(0, 0, 0), P(W, 0, 0), P(W, D, 0), P(0, D, 0), P(0, 0, H), P(W, 0, H), P(W, D, H), P(0, D, H)]
  const minX = Math.min(...all.map((p) => p[0])), maxX = Math.max(...all.map((p) => p[0]))
  const minY = Math.min(...all.map((p) => p[1])), maxY = Math.max(...all.map((p) => p[1]))
  const pad = Math.max(maxX - minX, maxY - minY) * 0.12
  const fs = (maxX - minX) / 30
  const open = params.lid === 'none'
  const mid = (a: [number, number], b: [number, number]): [number, number] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  const lw = mid(P(0, 0, 0), P(W, 0, 0)), ld = mid(P(W, 0, 0), P(W, D, 0)), lh = mid(P(0, 0, 0), P(0, 0, H))
  return (
    <svg viewBox={`${minX - pad} ${minY - pad} ${maxX - minX + 2 * pad} ${maxY - minY + 2 * pad}`} className="h-full w-full" role="img" aria-label="Boîte assemblée">
      <polygon points={poly([[0, 0, 0], [W, 0, 0], [W, 0, H], [0, 0, H]])} fill="#2c3643" stroke={CUT} strokeWidth={fs / 8} strokeLinejoin="round" />
      <polygon points={poly([[W, 0, 0], [W, D, 0], [W, D, H], [W, 0, H]])} fill="#202630" stroke={CUT} strokeWidth={fs / 8} strokeLinejoin="round" />
      <polygon points={poly([[0, 0, H], [W, 0, H], [W, D, H], [0, D, H]])} fill={open ? '#15191F' : '#34404f'} stroke={CUT} strokeWidth={fs / 8} strokeLinejoin="round" />
      {open && <polygon points={poly([[t, t, H], [W - t, t, H], [W - t, D - t, H], [t, D - t, H]])} fill="#0e1116" stroke={INK} strokeWidth={fs / 12} />}
      {params.lid === 'lip' && <polygon points={poly([[t, t, H], [W - t, t, H], [W - t, D - t, H], [t, D - t, H]])} fill="none" stroke={INK} strokeWidth={fs / 12} strokeDasharray={`${fs / 2} ${fs / 3}`} />}
      {params.lid === 'hinge' && <polyline points={poly([[0, D, H], [W, D, H]])} fill="none" stroke={SLIT} strokeWidth={fs / 3} strokeLinecap="round" />}
      <text x={lw[0] - fs * 2} y={lw[1] + fs * 2.2} fontSize={fs} fill={INK}>{W.toFixed(1)} mm</text>
      <text x={ld[0] + fs * 0.8} y={ld[1] + fs * 1.6} fontSize={fs} fill={INK}>{D.toFixed(1)} mm</text>
      <text x={lh[0] - fs * 5.5} y={lh[1] - (H * 0.5)} fontSize={fs} fill={INK}>{H.toFixed(1)} mm</text>
      {params.lid === 'hinge' && <text x={P(W / 2, D, H)[0] - fs * 5} y={P(W / 2, D, H)[1] - fs * 0.8} fontSize={fs} fill={SLIT}>charnière (arrière)</text>}
    </svg>
  )
}
