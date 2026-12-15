import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { Camera, Crosshair, Eye, EyeOff, Maximize2, MousePointerClick, Plus, RefreshCw, Target, Trash2, Video, VideoOff } from 'lucide-react'
import { calibrate, CalibrationError, imageToMachine, machineToImage, quality, MAX_POINTS, MIN_POINTS, NO_ADJUST, type Adjust, type CalibPoint } from '@shared/calibration'
import { useStore } from '@/store'
import { captureFrame, RESOLUTIONS, useCamera } from '@/lib/camera'
import { laserDo, useLaser } from '@/lib/laser'
import { elementGeometry } from '@/lib/trace'
import { Btn, cx, IconBtn, Modal, Notice, NumField } from './ui'

interface Slot {
  u?: number
  v?: number
  x: string
  y: string
}
const emptySlots = (): Slot[] => Array.from({ length: 4 }, () => ({ x: '', y: '' }))
const num = (s: string): number => (s.trim() === '' ? NaN : Number(s.replace(',', '.')))

/** Caméra USB (flux réel, jamais simulé), calibration par perspective et superposition des contours. */
export function CameraView(): JSX.Element {
  const cam = useCamera()
  const snap = useLaser((l) => l.snap)
  const elements = useStore((s) => s.elements)
  const sheet = useStore((s) => s.sheet)
  const notify = useStore((s) => s.notify)
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: 600, h: 400 })
  const [frame, setFrame] = useState<{ w: number; h: number } | null>(null)

  const [calibrating, setCalibrating] = useState(false)
  const [slots, setSlots] = useState<Slot[]>(emptySlots())
  const [armed, setArmed] = useState<number | null>(null)
  const [pick, setPick] = useState(false)
  const [target, setTarget] = useState<[number, number] | null>(null)
  const [confirmGo, setConfirmGo] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void cam.load()
    return () => useCamera.getState().stop() // libère la caméra (et son voyant) en quittant l'écran
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    v.srcObject = cam.stream
    if (cam.stream) void v.play().catch(() => undefined)
  }, [cam.stream])

  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setBox({ w: Math.max(50, el.clientWidth), h: Math.max(50, el.clientHeight) }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const vw = frame?.w ?? cam.actual?.w ?? 16, vh = frame?.h ?? cam.actual?.h ?? 9
  const fit = useMemo(() => {
    const w = Math.min(box.w, box.h * (vw / vh))
    return { w, h: w * (vh / vw) }
  }, [box, vw, vh])

  const report = snap?.report
  const wco = report?.wco ?? null
  const connected = snap?.connection === 'connected'
  const off: [number, number] = [wco?.[0] ?? 0, wco?.[1] ?? 0]
  const cal = cam.calibration
  const center: [number, number] = [sheet.width / 2 + off[0], sheet.height / 2 + off[1]]

  const shapes = useMemo(() => {
    const out: Array<{ pts: Array<[number, number]>; engrave: boolean }> = []
    for (const el of elements) {
      if (!el.visible) continue
      const g = elementGeometry(el, sheet, 0.3)
      for (const r of g.rings) out.push({ pts: [...r, r[0]], engrave: el.operation === 'engrave' })
      for (const o of g.open) out.push({ pts: o, engrave: el.operation === 'engrave' })
    }
    return out
  }, [elements, sheet])

  // résultat de calibration en cours
  const draft = useMemo(() => {
    const pts: CalibPoint[] = []
    for (const s of slots) {
      const x = num(s.x), y = num(s.y)
      if (s.u !== undefined && s.v !== undefined && Number.isFinite(x) && Number.isFinite(y)) pts.push({ u: s.u, v: s.v, x, y })
    }
    if (pts.length < MIN_POINTS) return { pts, error: null as string | null, fit: null }
    try {
      return { pts, error: null, fit: calibrate(pts) }
    } catch (e) {
      return { pts, error: e instanceof CalibrationError ? e.message : 'Calcul impossible.', fit: null }
    }
  }, [slots])

  // dessin de la superposition
  useEffect(() => {
    const c = canvasRef.current
    if (!c) return
    const dpr = window.devicePixelRatio || 1
    c.width = Math.round(fit.w * dpr)
    c.height = Math.round(fit.h * dpr)
    const g = c.getContext('2d')!
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, fit.w, fit.h)
    const px = (u: number, v: number): [number, number] => [u * fit.w, v * fit.h]
    const marker = (u: number, v: number, label: string, color: string): void => {
      const [x, y] = px(u, v)
      g.strokeStyle = color
      g.lineWidth = 1.5
      g.beginPath(); g.moveTo(x - 9, y); g.lineTo(x + 9, y); g.moveTo(x, y - 9); g.lineTo(x, y + 9); g.stroke()
      g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.stroke()
      g.fillStyle = color; g.font = '12px sans-serif'; g.fillText(label, x + 10, y - 8)
    }
    if (calibrating) {
      slots.forEach((s, i) => { if (s.u !== undefined && s.v !== undefined) marker(s.u, s.v, String(i + 1), '#12D6C5') })
      return
    }
    if (!cal || !cam.overlay) return
    const toImg = (wx: number, wy: number): [number, number] | null => {
      const m = machineToImage(cal, wx + off[0], wy + off[1], center)
      return m ? px(m[0], m[1]) : null
    }
    const poly = (pts: Array<[number, number]>, color: string, width: number, dash: number[] = []): void => {
      g.beginPath(); g.setLineDash(dash); g.strokeStyle = color; g.lineWidth = width
      let first = true
      for (const [wx, wy] of pts) {
        const p = toImg(wx, wy)
        if (!p) continue
        if (first) { g.moveTo(p[0], p[1]); first = false } else g.lineTo(p[0], p[1])
      }
      g.stroke(); g.setLineDash([])
    }
    const mach = machineArea(snap?.info?.settings)
    poly([[-off[0], -off[1]], [mach.w - off[0], -off[1]], [mach.w - off[0], mach.h - off[1]], [-off[0], mach.h - off[1]], [-off[0], -off[1]]], 'rgba(155,166,181,0.7)', 1, [6, 5])
    poly([[0, 0], [sheet.width, 0], [sheet.width, sheet.height], [0, sheet.height], [0, 0]], '#F28A35', 1.5, [])
    for (const s of shapes) poly(s.pts, s.engrave ? '#F28A35' : '#12D6C5', 1.6)
    const origin = toImg(0, 0)
    if (origin) { g.fillStyle = '#F3F5F7'; g.beginPath(); g.arc(origin[0], origin[1], 3.5, 0, Math.PI * 2); g.fill(); g.font = '11px sans-serif'; g.fillText('X0 Y0', origin[0] + 6, origin[1] - 6) }
    if (connected && report?.mpos) {
      const h = machineToImage(cal, report.mpos[0], report.mpos[1], center)
      if (h) marker(h[0], h[1], 'tête', '#F3F5F7')
    }
    if (target) {
      const t = machineToImage(cal, target[0], target[1], center)
      if (t) marker(t[0], t[1], 'cible', '#E74C4C')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fit, cal, cam.overlay, shapes, sheet, calibrating, slots, report, target, connected, snap?.info])

  const onClick = (e: MouseEvent<HTMLCanvasElement>): void => {
    const r = e.currentTarget.getBoundingClientRect()
    const u = (e.clientX - r.left) / r.width, v = (e.clientY - r.top) / r.height
    if (armed !== null) {
      setSlots((s) => s.map((x, i) => (i === armed ? { ...x, u, v } : x)))
      setArmed(null)
    } else if (pick && cal) {
      const m = imageToMachine(cal, u, v)
      if (m) setTarget([Math.round(m[0] * 100) / 100, Math.round(m[1] * 100) / 100])
    }
  }

  const frameSize = (): { w: number; h: number } => {
    const v = videoRef.current
    return { w: v?.videoWidth || cam.actual?.w || 1280, h: v?.videoHeight || cam.actual?.h || 720 }
  }

  const saveDraft = async (): Promise<void> => {
    if (!cam.activeId || !draft.fit) return
    const label = cam.devices.find((d) => d.id === cam.activeId)?.label ?? ''
    const saved = await cam.saveCalibration({ cameraId: cam.activeId, cameraLabel: label, frame: frameSize(), points: draft.pts, adjust: cal?.adjust ?? NO_ADJUST })
    if (saved) { setCalibrating(false); notify('success', 'Calibration enregistrée.') }
  }
  const saveAdjust = async (adjust: Adjust): Promise<void> => {
    if (!cal || !cam.activeId) return
    await cam.saveCalibration({ cameraId: cal.cameraId, cameraLabel: cal.cameraLabel, frame: cal.frame, points: cal.points, adjust })
  }
  const startCalibration = (fromExisting: boolean): void => {
    setPick(false); setTarget(null)
    setSlots(fromExisting && cal ? cal.points.map((p) => ({ u: p.u, v: p.v, x: String(p.x), y: String(p.y) })) : emptySlots())
    setCalibrating(true)
  }
  const fillCorners = (): void => {
    const c: Array<[number, number]> = [[0, 0], [sheet.width, 0], [sheet.width, sheet.height], [0, sheet.height]]
    setSlots((s) => s.map((x, i) => (i < 4 ? { ...x, x: String(round(c[i][0] + off[0])), y: String(round(c[i][1] + off[1])) } : x)))
  }

  const goHere = async (): Promise<void> => {
    if (!target) return
    setConfirmGo(false)
    setBusy(true)
    await laserDo((a) => a.goTo(target[0] - off[0], target[1] - off[1], 3000))
    setBusy(false)
  }

  const fullscreen = (): void => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void stageRef.current?.requestFullscreen()
  }

  const on = cam.status === 'on'
  const q = cal ? quality(cal.rmsMm) : null
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <select value={cam.selectedId ?? ''} onChange={(e) => void cam.select(e.target.value)} aria-label="Caméra" className="h-8 min-w-0 max-w-[260px] flex-1 rounded-lg border border-line bg-bg/60 px-2 text-[12.5px] outline-none focus:border-accent">
          {cam.devices.length === 0 && <option value="">Aucune caméra détectée</option>}
          {cam.devices.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
        </select>
        <IconBtn onClick={() => void cam.refresh()} title="Actualiser la liste" aria-label="Actualiser la liste des caméras"><RefreshCw size={15} /></IconBtn>
        <select value={`${cam.width}x${cam.height}`} onChange={(e) => { const [w, h] = e.target.value.split('x').map(Number); void cam.setResolution(w, h) }} aria-label="Résolution" className="h-8 rounded-lg border border-line bg-bg/60 px-2 text-[12.5px] outline-none focus:border-accent">
          {RESOLUTIONS.map(([n, w, h]) => <option key={n} value={`${w}x${h}`}>{n}</option>)}
        </select>
        {on ? (
          <Btn icon={<VideoOff size={15} />} onClick={cam.stop}>Désactiver</Btn>
        ) : (
          <Btn variant="primary" icon={<Video size={15} />} loading={cam.status === 'starting'} disabled={cam.devices.length === 0 && cam.status !== 'error'} onClick={() => void cam.start()}>Activer</Btn>
        )}
        <div className="ml-auto flex gap-1">
          <IconBtn disabled={!on} onClick={() => videoRef.current && void captureFrame(videoRef.current)} title="Capturer une image" aria-label="Capturer une image"><Camera size={16} /></IconBtn>
          <IconBtn disabled={!on || !cal} active={cam.overlay} onClick={() => cam.setOverlay(!cam.overlay)} title={cam.overlay ? 'Masquer la superposition' : 'Afficher la superposition'} aria-label="Superposition">{cam.overlay ? <Eye size={16} /> : <EyeOff size={16} />}</IconBtn>
          <IconBtn disabled={!on} onClick={fullscreen} title="Plein écran (Échap pour quitter)" aria-label="Plein écran"><Maximize2 size={16} /></IconBtn>
        </div>
      </div>
      {cam.error && <Notice tone="danger">{cam.error}</Notice>}
      {on && cam.actual && <p className="text-[11.5px] text-muted">Image reçue : {cam.actual.w} × {cam.actual.h} px{(cam.actual.w !== cam.width || cam.actual.h !== cam.height) && ` (la caméra n'a pas fourni ${cam.width} × ${cam.height})`}.</p>}

      <div className="flex min-h-0 flex-1 gap-2.5">
        <div ref={stageRef} className="relative flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-hidden rounded-lg border border-line bg-[#0f1318]">
          <div ref={boxRef} className="absolute inset-0" />
          {!on && (
            <div className="relative text-center">
              <Camera size={34} className="mx-auto mb-3 text-muted" />
              <p className="font-medium">{cam.status === 'starting' ? 'Ouverture de la caméra…' : 'Caméra désactivée'}</p>
              <p className="mt-1 text-[12px] text-muted">{cam.devices.length ? 'Choisissez une caméra puis cliquez sur « Activer ».' : 'Aucune caméra USB détectée.'}</p>
            </div>
          )}
          <div className="relative" style={{ width: fit.w, height: fit.h, display: on ? 'block' : 'none' }}>
            <video ref={videoRef} muted playsInline onLoadedMetadata={(e) => setFrame({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight })} className="absolute inset-0 size-full" />
            <canvas ref={canvasRef} onClick={onClick} style={{ width: fit.w, height: fit.h }} className={cx('absolute inset-0', (armed !== null || pick) && 'cursor-crosshair')} />
          </div>
          {armed !== null && <div className="pointer-events-none absolute left-3 top-3 rounded-md bg-bg/80 px-2 py-1 text-[12px] text-accent">Cliquez sur l'image : point {armed + 1}</div>}
          {pick && !armed && <div className="pointer-events-none absolute left-3 top-3 rounded-md bg-bg/80 px-2 py-1 text-[12px] text-accent">Cliquez sur l'image pour choisir une cible</div>}
        </div>

        <aside className="flex w-[290px] shrink-0 flex-col gap-2.5 overflow-y-auto rounded-lg border border-line bg-bg/30 p-3 text-[12.5px]">
          <h3 className="flex items-center gap-2 text-[13px] font-semibold"><Target size={15} className="text-muted" /> Calibration</h3>
          {!on && !calibrating && <p className="text-muted">Activez la caméra pour calibrer ou voir la superposition.</p>}
          {on && !calibrating && !cal && (
            <>
              <p className="text-muted">Aucune calibration pour cette caméra. Elle relie l'image aux coordonnées de la machine pour superposer les pièces sur le matériau réel.</p>
              <Btn variant="primary" onClick={() => startCalibration(false)}>Calibrer</Btn>
            </>
          )}
          {on && !calibrating && cal && q && (
            <>
              <div className="rounded-lg border border-line px-2.5 py-2">
                <div className="flex justify-between"><span className="text-muted">Qualité</span><b className={q.ok ? 'text-accent' : 'text-danger'}>{q.label.split(':')[0]}</b></div>
                <div className="flex justify-between"><span className="text-muted">Erreur moyenne</span><b className="tabular-nums">{cal.rmsMm.toFixed(2)} mm</b></div>
                <div className="flex justify-between"><span className="text-muted">Erreur max.</span><b className="tabular-nums">{cal.maxMm.toFixed(2)} mm</b></div>
                <div className="flex justify-between"><span className="text-muted">Points</span><b>{cal.points.length}</b></div>
                <div className="flex justify-between"><span className="text-muted">Faite le</span><b>{new Date(cal.createdAt).toLocaleDateString('fr-FR')}</b></div>
              </div>
              {!q.ok && <Notice tone="danger">{q.label}</Notice>}
              {Math.abs(cal.frame.w / cal.frame.h - vw / vh) > 0.02 && <Notice>Le format de l'image a changé depuis la calibration : recalibrez.</Notice>}
              {!connected && <Notice>Laser non connecté : la position de l'origine est supposée à zéro, la superposition peut être décalée.</Notice>}
              <div className="space-y-1.5">
                <div className="text-[11.5px] text-muted">Réglage fin de l'affichage (n'agit pas sur la machine)</div>
                <NumField label="Décal. X" unit="mm" digits={1} step={0.5} min={-50} max={50} value={cal.adjust.dx} onCommit={(v) => void saveAdjust({ ...cal.adjust, dx: v })} />
                <NumField label="Décal. Y" unit="mm" digits={1} step={0.5} min={-50} max={50} value={cal.adjust.dy} onCommit={(v) => void saveAdjust({ ...cal.adjust, dy: v })} />
                <NumField label="Échelle" unit="%" digits={1} step={0.5} min={-20} max={20} value={cal.adjust.scalePct} onCommit={(v) => void saveAdjust({ ...cal.adjust, scalePct: v })} />
              </div>
              <div className="space-y-1.5 rounded-lg border border-line px-2.5 py-2">
                <Btn className="w-full" icon={<MousePointerClick size={15} />} onClick={() => { setPick(!pick); if (pick) setTarget(null) }} variant={pick ? 'primary' : 'secondary'}>{pick ? 'Choix de cible actif' : 'Choisir un point sur l’image'}</Btn>
                {target && (
                  <>
                    <p className="tabular-nums text-muted">Cible : X {(target[0] - off[0]).toFixed(1)} · Y {(target[1] - off[1]).toFixed(1)} mm (travail)</p>
                    <Btn className="w-full" icon={<Crosshair size={15} />} loading={busy} disabled={snap?.status !== 'ready'} onClick={() => setConfirmGo(true)} title={snap?.status === 'ready' ? 'Déplacer la tête, laser éteint' : 'Laser non connecté ou machine pas prête'}>Amener la tête ici</Btn>
                    <p className="text-[11px] text-muted">Puis « Définir l'origine ici » (écran Préparer) pour placer le coin avant gauche de la plaque.</p>
                  </>
                )}
              </div>
              <div className="flex gap-1.5">
                <Btn className="flex-1" onClick={() => startCalibration(true)}>Recalibrer</Btn>
                <IconBtn onClick={() => void cam.deleteCalibration()} title="Supprimer la calibration" aria-label="Supprimer la calibration"><Trash2 size={15} /></IconBtn>
              </div>
            </>
          )}
          {calibrating && (
            <>
              <p className="text-muted">1. Choisissez au moins {MIN_POINTS} points bien répartis (idéalement aux 4 coins de la zone). 2. Pour chacun : « Placer » puis cliquez dessus sur l'image. 3. Indiquez ses coordonnées machine (mm), ou amenez la tête dessus et utilisez « Tête ».</p>
              <Btn onClick={fillCorners} title="Coordonnées des 4 coins de la plaque (origine actuelle comprise)">Remplir avec les coins de la plaque</Btn>
              <ul className="space-y-1.5">
                {slots.map((s, i) => (
                  <li key={i} className="rounded-lg border border-line px-2 py-1.5">
                    <div className="flex items-center gap-1.5">
                      <span className={cx('grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold', s.u !== undefined ? 'bg-accent text-[#06201d]' : 'bg-line text-muted')}>{i + 1}</span>
                      <Btn className="h-7 px-2 text-[11.5px]" variant={armed === i ? 'primary' : 'secondary'} onClick={() => setArmed(armed === i ? null : i)}>{s.u !== undefined ? 'Replacer' : 'Placer'}</Btn>
                      <Btn className="h-7 px-2 text-[11.5px]" disabled={!connected || !report?.mpos} title="Utiliser la position actuelle de la tête" onClick={() => report?.mpos && setSlots((a) => a.map((x, k) => (k === i ? { ...x, x: String(round(report.mpos![0])), y: String(round(report.mpos![1])) } : x)))}>Tête</Btn>
                      {slots.length > MIN_POINTS && <IconBtn className="ml-auto size-7" onClick={() => setSlots((a) => a.filter((_, k) => k !== i))} aria-label="Retirer ce point"><Trash2 size={13} /></IconBtn>}
                    </div>
                    <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                      <label className="flex items-center gap-1 text-muted">X<input inputMode="decimal" value={s.x} onChange={(e) => setSlots((a) => a.map((v, k) => (k === i ? { ...v, x: e.target.value } : v)))} className="h-7 w-full min-w-0 rounded-md border border-line bg-bg/60 px-1.5 text-right text-ink outline-none focus:border-accent" /></label>
                      <label className="flex items-center gap-1 text-muted">Y<input inputMode="decimal" value={s.y} onChange={(e) => setSlots((a) => a.map((v, k) => (k === i ? { ...v, y: e.target.value } : v)))} className="h-7 w-full min-w-0 rounded-md border border-line bg-bg/60 px-1.5 text-right text-ink outline-none focus:border-accent" /></label>
                    </div>
                  </li>
                ))}
              </ul>
              {slots.length < MAX_POINTS && <Btn icon={<Plus size={14} />} onClick={() => setSlots((a) => [...a, { x: '', y: '' }])}>Ajouter un point</Btn>}
              {draft.error && <Notice tone="danger">{draft.error}</Notice>}
              {draft.fit && (
                <div className="rounded-lg border border-line px-2.5 py-2">
                  <div className="flex justify-between"><span className="text-muted">Erreur moyenne</span><b className="tabular-nums">{draft.fit.rmsMm.toFixed(2)} mm</b></div>
                  <div className="flex justify-between"><span className="text-muted">Erreur max.</span><b className="tabular-nums">{draft.fit.maxMm.toFixed(2)} mm</b></div>
                  <div className={cx('mt-1', quality(draft.fit.rmsMm).ok ? 'text-accent' : 'text-danger')}>{quality(draft.fit.rmsMm).label}</div>
                </div>
              )}
              <div className="flex gap-1.5">
                <Btn variant="primary" className="flex-1" disabled={!draft.fit} onClick={() => void saveDraft()}>Enregistrer</Btn>
                <Btn onClick={() => { setCalibrating(false); setArmed(null) }}>Annuler</Btn>
              </div>
            </>
          )}
          <p className="mt-auto text-[11px] leading-snug text-muted">Calibration valable pour le plan où se trouvent les points : une matière épaisse est vue décalée, et la distorsion de l'objectif n'est pas corrigée. Recalibrez si la caméra bouge. La caméra n'est jamais un dispositif de sécurité.</p>
        </aside>
      </div>

      {confirmGo && target && (
        <Modal title="Amener la tête à cette cible ?" onClose={() => setConfirmGo(false)}>
          <div className="space-y-3 text-[13px]">
            <p>La tête va se déplacer (laser éteint) en <b>X {(target[0] - off[0]).toFixed(1)} mm, Y {(target[1] - off[1]).toFixed(1)} mm</b> (coordonnées de travail), à 3 000 mm/min.</p>
            <p className="text-muted">Position calculée à partir de la caméra, avec l'erreur indiquée par la calibration. Gardez la main près de l'arrêt d'urgence et vérifiez que rien ne gêne le trajet.</p>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <Btn onClick={() => setConfirmGo(false)}>Annuler</Btn>
            <Btn variant="primary" onClick={() => void goHere()}>Déplacer la tête</Btn>
          </div>
        </Modal>
      )}
    </div>
  )
}

const round = (v: number): number => Math.round(v * 100) / 100
const machineArea = (s?: Record<string, number>): { w: number; h: number } => ({ w: s?.['130'] ?? useStore.getState().machine.width, h: s?.['131'] ?? useStore.getState().machine.height })
