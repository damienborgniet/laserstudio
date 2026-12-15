import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Hand, MousePointer2, Copy, Trash2, Upload, Undo2, Redo2, Maximize, ZoomIn, ZoomOut, FileUp } from 'lucide-react'
import { elementBox, sheetArea, useStore, type LaserElement } from '@/store'
import { boxInside, niceStep, round, unionBox } from '@/lib/geometry'
import { withRotation, withSize } from '@/lib/transform'
import { importDropped, importFromDialog } from '@/lib/importFiles'
import { cx, IconBtn } from './ui'
import { ImageLayer } from './ImageLayer'

const RULER = 22
const PX_PER_MM_100 = 96 / 25.4

interface View { k: number; ox: number; oy: number }

type Gesture =
  | { type: 'pan'; sx: number; sy: number; ox: number; oy: number }
  | { type: 'move'; start: { x: number; y: number }; orig: Record<string, { x: number; y: number }>; box: { x: number; y: number; w: number; h: number }; started: boolean }
  | { type: 'resize'; id: string; cx: number; cy: number; d0: number; orig: LaserElement; started: boolean }
  | { type: 'rotate'; id: string; cx: number; cy: number; a0: number; rot0: number; orig: LaserElement; started: boolean }

export function Workspace(): JSX.Element {
  const elements = useStore((s) => s.elements)
  const selectedIds = useStore((s) => s.selectedIds)
  const tool = useStore((s) => s.tool)
  const machine = useStore((s) => s.machine)
  const sheet = useStore((s) => s.sheet)
  const canUndo = useStore((s) => s.past.length > 0)
  const canRedo = useStore((s) => s.future.length > 0)
  const st = useStore

  const hostRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const [size, setSize] = useState({ w: 800, h: 500 })
  const [view, setView] = useState<View>({ k: 1, ox: 0, oy: 0 })
  const [autoFit, setAutoFit] = useState(true)
  const [spaceDown, setSpaceDown] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const gesture = useRef<Gesture | null>(null)

  const fit = useCallback(
    (w = size.w, h = size.h) => {
      const pad = 24
      const k = Math.max(0.2, Math.min((w - pad * 2) / machine.width, (h - pad * 2) / machine.height))
      setView({ k, ox: (w - machine.width * k) / 2, oy: (h - machine.height * k) / 2 })
    },
    [machine.width, machine.height, size.w, size.h]
  )

  useLayoutEffect(() => {
    const el = hostRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ w: Math.max(100, el.clientWidth - RULER), h: Math.max(100, el.clientHeight - RULER) }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  useEffect(() => {
    if (autoFit) fit()
  }, [autoFit, fit])

  // Espace = main temporaire.
  useEffect(() => {
    const isField = (t: EventTarget | null): boolean => t instanceof HTMLInputElement
    const down = (e: KeyboardEvent): void => {
      if (e.code !== 'Space' || isField(e.target)) return
      e.preventDefault()
      setSpaceDown(true)
    }
    const up = (e: KeyboardEvent): void => {
      if (e.code === 'Space') setSpaceDown(false)
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [])

  const toMm = useCallback(
    (e: { clientX: number; clientY: number }) => {
      const r = svgRef.current!.getBoundingClientRect()
      return { x: (e.clientX - r.left - view.ox) / view.k, y: (e.clientY - r.top - view.oy) / view.k }
    },
    [view]
  )

  // Zoom molette centré sur le curseur.
  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      const r = svg.getBoundingClientRect()
      const px = e.clientX - r.left
      const py = e.clientY - r.top
      setAutoFit(false)
      setView((v) => {
        const k = Math.min(20, Math.max(0.2, v.k * Math.exp(-e.deltaY * 0.0015)))
        const f = k / v.k
        return { k, ox: px - (px - v.ox) * f, oy: py - (py - v.oy) * f }
      })
    }
    svg.addEventListener('wheel', onWheel, { passive: false })
    return () => svg.removeEventListener('wheel', onWheel)
  }, [])

  const zoomBy = (f: number): void => {
    setAutoFit(false)
    setView((v) => {
      const k = Math.min(20, Math.max(0.2, v.k * f))
      const cx = size.w / 2
      const cy = size.h / 2
      return { k, ox: cx - (cx - v.ox) * (k / v.k), oy: cy - (cy - v.oy) * (k / v.k) }
    })
  }

  const area = useMemo(() => sheetArea(sheet), [sheet])
  const visible = elements.filter((e) => e.visible)
  const selected = visible.filter((e) => selectedIds.includes(e.id))
  const single = selected.length === 1 ? selected[0] : null

  // ---------- gestes ----------
  const onBackgroundDown = (e: React.PointerEvent): void => {
    if (e.button === 1 || tool === 'hand' || spaceDown) {
      gesture.current = { type: 'pan', sx: e.clientX, sy: e.clientY, ox: view.ox, oy: view.oy }
      setAutoFit(false)
      ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    } else if (e.button === 0 && !e.shiftKey) st.getState().select([])
  }

  const onElementDown = (e: React.PointerEvent, el: LaserElement): void => {
    if (e.button === 1 || tool === 'hand' || spaceDown) return // laisse le fond gérer la pan
    e.stopPropagation()
    if (e.button !== 0) return
    const s = st.getState()
    if (e.shiftKey || e.ctrlKey) s.select([el.id], true)
    else if (!s.selectedIds.includes(el.id)) s.select([el.id])
    const ids = st.getState().selectedIds
    if (!ids.includes(el.id)) return // désélectionné par bascule
    const sel = st.getState().elements.filter((x) => ids.includes(x.id))
    const box = unionBox(sel.map(elementBox))!
    gesture.current = { type: 'move', start: toMm(e), orig: Object.fromEntries(sel.map((x) => [x.id, { x: x.x, y: x.y }])), box, started: false }
    svgRef.current!.setPointerCapture(e.pointerId)
  }

  const onHandleDown = (e: React.PointerEvent, el: LaserElement, type: 'resize' | 'rotate'): void => {
    e.stopPropagation()
    if (e.button !== 0) return
    const c = { x: el.x + el.w / 2, y: el.y + el.h / 2 }
    const p = toMm(e)
    if (type === 'resize') gesture.current = { type, id: el.id, cx: c.x, cy: c.y, d0: Math.hypot(p.x - c.x, p.y - c.y) || 1, orig: el, started: false }
    else gesture.current = { type, id: el.id, cx: c.x, cy: c.y, a0: Math.atan2(p.y - c.y, p.x - c.x), rot0: el.rotation, orig: el, started: false }
    svgRef.current!.setPointerCapture(e.pointerId)
  }

  const onPointerMove = (e: React.PointerEvent): void => {
    const g = gesture.current
    if (!g) return
    const s = st.getState()
    if (g.type === 'pan') return setView((v) => ({ ...v, ox: g.ox + e.clientX - g.sx, oy: g.oy + e.clientY - g.sy }))
    const p = toMm(e)
    if (g.type === 'move') {
      const dx = p.x - g.start.x
      const dy = p.y - g.start.y
      if (!g.started) {
        if (Math.hypot(dx, dy) * view.k < 3) return
        g.started = true
        s.checkpoint()
      }
      let ddx = dx
      let ddy = dy
      if (e.shiftKey) Math.abs(dx) > Math.abs(dy) ? (ddy = 0) : (ddx = 0) // axe verrouillé
      const moved = { x: g.box.x + ddx, y: g.box.y + ddy, w: g.box.w, h: g.box.h }
      const fix = shiftBox(moved)
      if (!fix) return
      const patches: Record<string, { x: number; y: number }> = {}
      for (const [id, o] of Object.entries(g.orig)) patches[id] = { x: round(o.x + ddx + fix.dx, 2), y: round(o.y + ddy + fix.dy, 2) }
      s.patchMany(patches)
    } else if (g.type === 'resize') {
      const f = Math.hypot(p.x - g.cx, p.y - g.cy) / g.d0
      const next = withSize(g.orig, g.orig.w * f, g.orig.h * f, area)
      if (!next) return
      if (!g.started) ((g.started = true), s.checkpoint())
      s.patch(g.id, { x: round(next.x, 3), y: round(next.y, 3), w: round(next.w, 3), h: round(next.h, 3) })
    } else if (g.type === 'rotate') {
      let rot = g.rot0 + ((Math.atan2(p.y - g.cy, p.x - g.cx) - g.a0) * 180) / Math.PI
      if (e.shiftKey) rot = Math.round(rot / 15) * 15
      const next = withRotation(g.orig, round(rot, 1), area)
      if (!next) return
      if (!g.started) ((g.started = true), s.checkpoint())
      s.patch(g.id, { rotation: next.rotation, x: round(next.x, 3), y: round(next.y, 3) })
    }
  }
  const shiftBox = (b: { x: number; y: number; w: number; h: number }): { dx: number; dy: number } | null => {
    if (b.w > area.w || b.h > area.h) return null
    return {
      dx: b.x < area.x ? area.x - b.x : b.x + b.w > area.x + area.w ? area.x + area.w - (b.x + b.w) : 0,
      dy: b.y < area.y ? area.y - b.y : b.y + b.h > area.y + area.h ? area.y + area.h - (b.y + b.h) : 0
    }
  }
  const endGesture = (e: React.PointerEvent): void => {
    gesture.current = null
    if (svgRef.current?.hasPointerCapture(e.pointerId)) svgRef.current.releasePointerCapture(e.pointerId)
  }

  // ---------- rendu ----------
  const hs = 9 / view.k
  const cursor = gesture.current?.type === 'pan' ? 'grabbing' : tool === 'hand' || spaceDown ? 'grab' : 'default'
  const zoomPct = Math.round((view.k / PX_PER_MM_100) * 100)
  const oversize = sheet.width > machine.width || sheet.height > machine.height

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-panel">
      {/* pastilles de dimensions */}
      <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2 text-[12px]">
        <span className="rounded-md border border-line bg-bg/60 px-2 py-1 text-muted">Zone machine : {machine.width} × {machine.height} mm</span>
        <span className={cx('rounded-md border px-2 py-1', oversize ? 'border-danger/60 bg-danger/10 text-danger' : 'border-line bg-bg/60 text-muted')}>
          Matériau : {sheet.width} × {sheet.height} mm{oversize ? ' — dépasse la zone machine' : ''}
        </span>
      </div>

      <div
        ref={hostRef}
        className="relative min-h-0 flex-1"
        onDragOver={(e) => (e.preventDefault(), setDragOver(true))}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragOver(false)
          void importDropped(e.dataTransfer.files)
        }}
      >
        {/* règles */}
        <div className="absolute left-0 top-0 z-10 bg-panel2" style={{ width: RULER, height: RULER }} />
        <Ruler horizontal view={view} length={size.w} />
        <Ruler horizontal={false} view={view} length={size.h} />

        {/* barre d'outils */}
        <div className="absolute z-20 flex flex-col gap-1 rounded-xl border border-line bg-panel/95 p-1 shadow-panel" style={{ left: RULER + 10, top: RULER + 10 }}>
          <IconBtn active={tool === 'select'} onClick={() => st.getState().setTool('select')} title="Sélection (V)" aria-label="Sélection"><MousePointer2 size={17} /></IconBtn>
          <IconBtn active={tool === 'hand'} onClick={() => st.getState().setTool('hand')} title="Déplacer la vue (H ou Espace)" aria-label="Main"><Hand size={17} /></IconBtn>
          <div className="mx-1 h-px bg-line" />
          <IconBtn onClick={() => void importFromDialog()} title="Importer des SVG (Ctrl+O)" aria-label="Importer"><Upload size={17} /></IconBtn>
          <IconBtn disabled={!selectedIds.length} onClick={() => st.getState().duplicate(selectedIds)} title="Dupliquer (Ctrl+D)" aria-label="Dupliquer"><Copy size={17} /></IconBtn>
          <IconBtn disabled={!selectedIds.length} onClick={() => st.getState().remove(selectedIds)} title="Supprimer (Suppr)" aria-label="Supprimer"><Trash2 size={17} /></IconBtn>
        </div>

        <svg
          ref={svgRef}
          className="absolute touch-none"
          style={{ left: RULER, top: RULER, width: size.w, height: size.h, cursor }}
          onPointerMove={onPointerMove}
          onPointerUp={endGesture}
          onPointerCancel={endGesture}
        >
          <defs>
            <pattern id="grid10" width={10} height={10} patternUnits="userSpaceOnUse"><path d="M10 0H0V10" fill="none" stroke="#fff" strokeOpacity={0.05} strokeWidth={0.5} vectorEffect="non-scaling-stroke" /></pattern>
            <pattern id="grid50" width={50} height={50} patternUnits="userSpaceOnUse"><path d="M50 0H0V50" fill="none" stroke="#fff" strokeOpacity={0.1} strokeWidth={0.8} vectorEffect="non-scaling-stroke" /></pattern>
          </defs>
          <rect width="100%" height="100%" fill="#1a1f27" onPointerDown={onBackgroundDown} />
          <g transform={`translate(${view.ox} ${view.oy}) scale(${view.k})`}>
            <rect width={machine.width} height={machine.height} fill="#161b22" stroke="#4a5666" strokeWidth={1.2} vectorEffect="non-scaling-stroke" onPointerDown={onBackgroundDown} />
            <rect width={machine.width} height={machine.height} fill="url(#grid10)" pointerEvents="none" />
            <rect width={machine.width} height={machine.height} fill="url(#grid50)" pointerEvents="none" />
            {/* plaque de matériau + zone utilisable */}
            <rect width={sheet.width} height={sheet.height} fill="#F28A35" fillOpacity={0.05} stroke="#F28A35" strokeWidth={1.4} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" pointerEvents="none" />
            <rect x={area.x} y={area.y} width={area.w} height={area.h} fill="none" stroke="#12D6C5" strokeOpacity={0.25} strokeWidth={1} strokeDasharray="2 3" vectorEffect="non-scaling-stroke" pointerEvents="none" />
            <circle r={4 / view.k} fill="#12D6C5" pointerEvents="none" />

            {visible.map((el) => {
              const out = !boxInside(elementBox(el), area)
              return (
                <g key={el.id} transform={`translate(${el.x + el.w / 2} ${el.y + el.h / 2}) rotate(${el.rotation}) translate(${-el.w / 2} ${-el.h / 2})`}>
                  {el.image && <ImageLayer el={el} />}
                  <svg
                    width={el.w}
                    height={el.h}
                    viewBox={`${el.viewBox.x} ${el.viewBox.y} ${el.viewBox.w} ${el.viewBox.h}`}
                    preserveAspectRatio="none"
                    overflow="visible"
                    className={cx('shape-ink', out && 'shape-out', el.image && 'shape-image')}
                    pointerEvents="none"
                    dangerouslySetInnerHTML={{ __html: el.markup }}
                  />
                  <rect width={el.w} height={el.h} fill="transparent" onPointerDown={(e) => onElementDown(e, el)} style={{ cursor: tool === 'select' && !spaceDown ? 'move' : cursor }} />
                </g>
              )
            })}

            {/* sélection */}
            {selected.length > 1 && (() => {
              const b = unionBox(selected.map(elementBox))!
              return <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="none" stroke="#12D6C5" strokeDasharray="5 3" strokeWidth={1.2} vectorEffect="non-scaling-stroke" pointerEvents="none" />
            })()}
            {selected.map((el) => (
              <g key={`sel-${el.id}`} transform={`translate(${el.x + el.w / 2} ${el.y + el.h / 2}) rotate(${el.rotation})`}>
                <rect x={-el.w / 2} y={-el.h / 2} width={el.w} height={el.h} fill="none" stroke="#12D6C5" strokeWidth={1.4} vectorEffect="non-scaling-stroke" pointerEvents="none" />
                {single && (
                  <>
                    <line x1={0} y1={-el.h / 2} x2={0} y2={-el.h / 2 - 22 / view.k} stroke="#12D6C5" strokeWidth={1} vectorEffect="non-scaling-stroke" pointerEvents="none" />
                    <circle cx={0} cy={-el.h / 2 - 22 / view.k} r={hs * 0.62} fill="#15191F" stroke="#12D6C5" strokeWidth={1.6} vectorEffect="non-scaling-stroke" style={{ cursor: 'grab' }} onPointerDown={(e) => onHandleDown(e, el, 'rotate')}>
                      <title>Rotation (Maj = pas de 15°)</title>
                    </circle>
                    {([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([sx, sy]) => (
                      <rect key={`${sx}${sy}`} x={(sx * el.w) / 2 - hs / 2} y={(sy * el.h) / 2 - hs / 2} width={hs} height={hs} rx={hs * 0.2} fill="#12D6C5" stroke="#15191F" strokeWidth={1} vectorEffect="non-scaling-stroke" style={{ cursor: sx * sy > 0 ? 'nwse-resize' : 'nesw-resize' }} onPointerDown={(e) => onHandleDown(e, el, 'resize')}>
                        <title>Redimensionner (proportions conservées)</title>
                      </rect>
                    ))}
                  </>
                )}
              </g>
            ))}
          </g>
        </svg>

        {elements.length === 0 && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center pl-[22px] pt-[22px]">
            <div className="fade-in rounded-xl border border-dashed border-line bg-panel/80 px-6 py-5 text-center">
              <FileUp className="mx-auto mb-2 text-accent" size={26} />
              <p className="font-medium">Glissez vos fichiers SVG ici</p>
              <p className="mt-1 text-[12px] text-muted">ou cliquez sur « Importer » à gauche (Ctrl+O)</p>
            </div>
          </div>
        )}
        {dragOver && <div className="pointer-events-none absolute inset-0 z-30 grid place-items-center border-2 border-dashed border-accent bg-accent/10 text-[15px] font-semibold text-accent">Déposez vos SVG pour les importer</div>}

        {/* barre du bas */}
        <div className="absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-line bg-panel/95 p-1 shadow-panel" style={{ marginLeft: RULER / 2 }}>
          <IconBtn disabled={!canUndo} onClick={() => st.getState().undo()} title="Annuler (Ctrl+Z)" aria-label="Annuler"><Undo2 size={16} /></IconBtn>
          <IconBtn disabled={!canRedo} onClick={() => st.getState().redo()} title="Rétablir (Ctrl+Y)" aria-label="Rétablir"><Redo2 size={16} /></IconBtn>
          <div className="mx-1 h-5 w-px bg-line" />
          <IconBtn onClick={() => (setAutoFit(true), fit())} title="Ajuster à la fenêtre" aria-label="Ajuster"><Maximize size={16} /></IconBtn>
          <IconBtn onClick={() => zoomBy(1 / 1.25)} title="Zoom arrière" aria-label="Zoom arrière"><ZoomOut size={16} /></IconBtn>
          <span className="w-12 text-center text-[12px] tabular-nums text-muted" title="100 % = taille réelle à l'écran">{zoomPct} %</span>
          <IconBtn onClick={() => zoomBy(1.25)} title="Zoom avant" aria-label="Zoom avant"><ZoomIn size={16} /></IconBtn>
        </div>
      </div>
    </div>
  )
}

function Ruler({ horizontal, view, length }: { horizontal: boolean; view: View; length: number }): JSX.Element {
  const step = niceStep(view.k, 55)
  const origin = horizontal ? view.ox : view.oy
  const from = Math.floor(-origin / view.k / step) * step
  const to = Math.ceil((length - origin) / view.k / step) * step
  const ticks: number[] = []
  for (let v = from; v <= to; v += step) ticks.push(v)
  const minor = step >= 5 ? step / 5 : 0
  const minors: number[] = []
  if (minor) for (let v = from; v <= to; v += minor) if (v % step !== 0) minors.push(v)
  const pos = (v: number): number => origin + v * view.k
  const style = horizontal ? { left: RULER, top: 0, width: length, height: RULER } : { left: 0, top: RULER, width: RULER, height: length }
  return (
    <svg className="absolute z-10 bg-panel2" style={style} aria-hidden>
      {minors.map((v) => (horizontal ? <line key={v} x1={pos(v)} x2={pos(v)} y1={RULER - 5} y2={RULER} stroke="#5b6675" /> : <line key={v} y1={pos(v)} y2={pos(v)} x1={RULER - 5} x2={RULER} stroke="#5b6675" />))}
      {ticks.map((v) =>
        horizontal ? (
          <g key={v}>
            <line x1={pos(v)} x2={pos(v)} y1={9} y2={RULER} stroke="#8793a3" />
            <text x={pos(v) + 3} y={10} fontSize={9.5} fill="#9BA6B5">{v}</text>
          </g>
        ) : (
          <g key={v}>
            <line y1={pos(v)} y2={pos(v)} x1={9} x2={RULER} stroke="#8793a3" />
            <text transform={`translate(10 ${pos(v) - 3}) rotate(-90)`} fontSize={9.5} fill="#9BA6B5">{v}</text>
          </g>
        )
      )}
      <line x1={horizontal ? 0 : RULER - 0.5} x2={horizontal ? length : RULER - 0.5} y1={horizontal ? RULER - 0.5 : 0} y2={horizontal ? RULER - 0.5 : length} stroke="#343E4A" />
    </svg>
  )
}
