import { useEffect, useMemo, useRef, useState } from 'react'
import { Copy } from 'lucide-react'
import { validateProgram } from '@shared/gcode'
import { useStore } from '@/store'
import { useLaser } from '@/lib/laser'
import { generateGcode, type Segment } from '@/lib/gcode/generate'
import { useRasters } from '@/lib/image/useRasters'
import { cx, Notice } from './ui'

const COLORS = { rapid: '#4b5766', cut: '#12D6C5', engrave: '#F28A35' } as const
const fmtTime = (s: number): string => {
  const m = Math.round(s / 60)
  return m < 1 ? `${Math.round(s)} s` : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`
}

/** Aperçu du parcours du G-code, avec avancement. Rien n'est envoyé à la machine ici. */
export function GcodePreview(): JSX.Element {
  const elements = useStore((s) => s.elements)
  const sheet = useStore((s) => s.sheet)
  const machine = useStore((s) => s.machine)
  const profile = useStore((s) => s.activeProfile)
  const settings = useLaser((l) => l.snap?.info?.settings)
  const [progress, setProgress] = useState(1)
  const [showRapid, setShowRapid] = useState(true)
  const [showText, setShowText] = useState(false)

  const area = useMemo(() => ({ width: settings?.['130'] ?? machine.width, height: settings?.['131'] ?? machine.height }), [settings, machine])
  const sMax = settings?.['30'] ?? 1000
  const rapid = Math.min(settings?.['110'] ?? 6000, settings?.['111'] ?? 6000)
  const { rasters, pending, errors: rasterErrors } = useRasters(elements)
  const laserMode = settings?.['32'] === undefined ? null : settings['32'] === 1
  const res = useMemo(() => generateGcode({ elements, sheet, profile, area, sMax, rapidSpeed: rapid, rasters, laserMode }), [elements, sheet, profile, area, sMax, rapid, rasters, laserMode])
  const check = useMemo(() => (res.errors.length ? null : validateProgram(res.lines, { maxX: area.width, maxY: area.height, sMax, feedMax: Math.min(6000, settings?.['110'] ?? 6000, settings?.['111'] ?? 6000) })), [res, area, sMax, settings])
  const problems = [...rasterErrors, ...(pending ? [] : res.errors), ...(check?.errors ?? [])]

  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState({ w: 600, h: 400 })
  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ w: Math.max(100, el.clientWidth), h: Math.max(100, el.clientHeight) }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    const c = canvas.current
    if (!c) return
    const dpr = window.devicePixelRatio || 1
    c.width = size.w * dpr
    c.height = size.h * dpr
    const g = c.getContext('2d')!
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, size.w, size.h)
    const pad = 28
    const k = Math.min((size.w - 2 * pad) / area.width, (size.h - 2 * pad) / area.height)
    const ox = (size.w - area.width * k) / 2, oy = (size.h - area.height * k) / 2
    const X = (x: number): number => ox + x * k
    const Y = (y: number): number => oy + (area.height - y) * k
    g.strokeStyle = '#343E4A'
    g.setLineDash([5, 4])
    g.strokeRect(X(0), Y(area.height), area.width * k, area.height * k)
    g.setLineDash([])
    g.fillStyle = 'rgba(242,138,53,0.06)'
    g.strokeStyle = '#F28A35'
    g.fillRect(X(0), Y(sheet.height), sheet.width * k, sheet.height * k)
    g.strokeRect(X(0), Y(sheet.height), sheet.width * k, sheet.height * k)
    g.fillStyle = '#9BA6B5'
    g.font = '11px sans-serif'
    g.fillText('X0 Y0', X(0) + 4, Y(0) - 5)
    const n = Math.floor(res.segments.length * progress)
    const draw = (kind: Segment['kind'], dash: boolean): void => {
      g.beginPath()
      g.strokeStyle = COLORS[kind]
      g.lineWidth = kind === 'rapid' ? 0.8 : 1.4
      g.setLineDash(dash ? [3, 3] : [])
      for (let i = 0; i < n; i++) {
        const s = res.segments[i]
        if (s.kind !== kind) continue
        g.moveTo(X(s.x0), Y(s.y0))
        g.lineTo(X(s.x1), Y(s.y1))
      }
      g.stroke()
    }
    if (showRapid) draw('rapid', true)
    draw('engrave', false)
    draw('cut', false)
    g.setLineDash([])
    if (n > 0) {
      const last = res.segments[n - 1]
      g.fillStyle = '#F3F5F7'
      g.beginPath()
      g.arc(X(last.x1), Y(last.y1), 4, 0, Math.PI * 2)
      g.fill()
    }
  }, [res, progress, showRapid, size, area, sheet])

  const st = res.stats
  const stat = (label: string, value: string): JSX.Element => (
    <div className="rounded-lg border border-line bg-bg/40 px-2.5 py-1.5"><div className="text-[11px] text-muted">{label}</div><div className="text-[13px] font-semibold tabular-nums">{value}</div></div>
  )
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5">
      <div ref={box} className="relative min-h-0 flex-1 overflow-hidden rounded-lg border border-line bg-[#0f1318]">
        <canvas ref={canvas} style={{ width: size.w, height: size.h }} className="absolute inset-0" />
        <div className="absolute left-3 top-3 flex gap-3 rounded-md bg-bg/70 px-2 py-1 text-[11px]">
          <span style={{ color: COLORS.cut }}>■ découpe</span><span style={{ color: COLORS.engrave }}>■ gravure</span><span style={{ color: '#7d8a9a' }}>┄ déplacements à vide</span>
        </div>
        {problems.length > 0 && !res.segments.length && <div className="absolute inset-0 grid place-items-center p-8 text-center text-[13px] text-muted">Aucun parcours à afficher.</div>}
      </div>
      {problems.map((p) => <Notice key={p} tone="danger">{p}</Notice>)}
      {res.warnings.map((w) => <Notice key={w}>{w}</Notice>)}
      <div className="grid grid-cols-5 gap-2">
        {stat('Découpe', `${Math.round(st.cutLength)} mm`)}
        {stat('Gravure', `${Math.round(st.engraveLength)} mm`)}
        {stat('À vide', `${Math.round(st.rapidLength)} mm`)}
        {stat('Durée (estimation)', st.estSeconds ? fmtTime(st.estSeconds) : '—')}
        {stat('Lignes G-code', String(st.lineCount))}
      </div>
      <div className="flex items-center gap-3 text-[12px] text-muted">
        <span className="shrink-0">Avancement</span>
        <input type="range" min={0} max={1000} value={Math.round(progress * 1000)} onChange={(e) => setProgress(Number(e.target.value) / 1000)} className="min-w-0 flex-1 accent-[#12D6C5]" aria-label="Avancement de l'aperçu" />
        <label className="flex shrink-0 cursor-pointer items-center gap-1.5"><input type="checkbox" checked={showRapid} onChange={(e) => setShowRapid(e.target.checked)} className="accent-[#12D6C5]" /> À vide</label>
        <button onClick={() => setShowText(!showText)} className="shrink-0 text-accent hover:underline">{showText ? 'Masquer le G-code' : 'Voir le G-code'}</button>
      </div>
      {showText && (
        <div className="relative">
          <button
            onClick={() => void navigator.clipboard.writeText(res.lines.join('\n')).then(() => useStore.getState().notify('success', 'G-code copié.'))}
            className="absolute right-2 top-2 z-10 flex items-center gap-1 rounded-md border border-line bg-panel2 px-2 py-1 text-[11px] hover:border-accent/60" title="Copier le G-code complet"
          ><Copy size={12} /> Copier</button>
          <pre className={cx('max-h-40 overflow-auto rounded-lg border border-line bg-bg/60 p-2 font-mono text-[11px] leading-snug')}>{res.lines.slice(0, 400).join('\n')}{res.lines.length > 400 ? `\n… (${res.lines.length - 400} lignes de plus)` : ''}</pre>
        </div>
      )}
    </div>
  )
}
