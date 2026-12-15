import { useState, type ReactNode } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Crosshair, Eye, Fan, Home, MapPin, Move, OctagonX, Plug, Route, Square } from 'lucide-react'
import { MANUAL, STATUS_LABEL } from '@shared/laser'
import { useStore } from '@/store'
import { laserDo, useLaser } from '@/lib/laser'
import { contourStrokes, orderStrokes, pathLength, piecesFrame, pointCount, sheetFrame, type Stroke } from '@/lib/trace'
import { Btn, cx, Modal, Notice, Panel, Toggle } from './ui'

const STEPS = [0.1, 1, 10, 50]
const SPEEDS: Array<[string, number]> = [['Lent', 1000], ['Normal', 3000], ['Rapide', 6000]]

type Kind = 'sheet' | 'pieces' | 'contours'
interface Pending {
  title: string
  body: ReactNode
  go: () => Promise<void>
  danger?: boolean
  confirm: string
}

const Chip = ({ on, children, onClick, disabled }: { on: boolean; children: ReactNode; onClick: () => void; disabled?: boolean }): JSX.Element => (
  <button onClick={onClick} disabled={disabled} className={cx('rounded-md border px-2 py-1 text-[11.5px] tabular-nums transition-colors disabled:opacity-40', on ? 'border-accent bg-accent/15 text-accent' : 'border-line text-muted hover:text-ink')}>{children}</button>
)

/** Cadre de pilotage manuel : position, déplacements, origine, air assist, tracé de repérage (faisceau visible), arrêt. */
export function LaserControl(): JSX.Element {
  const snap = useLaser((l) => l.snap)
  const setScreen = useStore((s) => s.setScreen)
  const sheet = useStore((s) => s.sheet)
  const elements = useStore((s) => s.elements)
  const notify = useStore((s) => s.notify)
  const [step, setStep] = useState(10)
  const [speed, setSpeed] = useState(3000)
  const [beam, setBeam] = useState(false)
  const [power, setPower] = useState(1)
  const [pending, setPending] = useState<Pending | null>(null)
  const [busy, setBusy] = useState(false)

  const status = snap?.status ?? 'disconnected'
  const connected = snap?.connection === 'connected'
  const ready = status === 'ready'
  const settings = snap?.info?.settings ?? {}
  const laserMode = settings['32'] === 1
  const maxX = settings['130'], maxY = settings['131']
  const feedCap = Math.min(MANUAL.feedMax, settings['110'] ?? MANUAL.feedMax, settings['111'] ?? MANUAL.feedMax)
  const spd = Math.min(speed, feedCap)
  const tracing = snap?.job?.running === true
  const r = snap?.report
  const work = r?.mpos && r.wco ? ([r.mpos[0] - r.wco[0], r.mpos[1] - r.wco[1]] as const) : null
  const airReal = r?.accessory ? /[FM]/.test(r.accessory) : null
  const sim = snap?.port?.simulated

  const run = async (fn: () => Promise<boolean>): Promise<void> => {
    setBusy(true)
    try { await fn() } finally { setBusy(false) }
  }
  const jog = (dx: number, dy: number): void => void run(() => laserDo((a) => a.jog(dx * step, dy * step, spd)))

  const askTrace = (kind: Kind): void => {
    let strokes: Stroke[]
    let label: string
    let approx = 0
    if (kind === 'sheet') { strokes = sheetFrame(sheet); label = 'le cadre de la plaque' }
    else if (kind === 'pieces') { strokes = piecesFrame(elements, sheet); label = 'le cadre des pièces' }
    else { const c = contourStrokes(elements, sheet); strokes = orderStrokes(c.strokes); approx = c.approximated; label = 'les contours des pièces' }
    if (!strokes.length) return notify('info', 'Aucune pièce visible à repérer.')
    if (pointCount(strokes) > MANUAL.tracePointsMax) return notify('error', 'Contours trop détaillés pour un repérage : utilisez le cadre des pièces.')
    const len = pathLength(strokes)
    const secs = Math.round((len / spd) * 60)
    const withBeam = beam
    setPending({
      title: withBeam ? 'Allumer le faisceau visible ?' : 'Lancer le repérage à blanc ?',
      confirm: withBeam ? 'Tracer avec le faisceau' : 'Lancer le repérage',
      danger: withBeam,
      body: (
        <div className="space-y-3 text-[13px]">
          <p>La tête va parcourir <b>{label}</b> : environ {Math.round(len)} mm à {spd} mm/min, soit ~{secs} s (estimation).</p>
          {withBeam ? (
            <>
              <p>Le laser sera allumé à <b>{power} %</b> pendant le trajet (mode dynamique M4 : il s'éteint à l'arrêt). Cela ne devrait pas graver, mais un léger marquage reste possible selon la matière et la vitesse : testez d'abord sur une chute.</p>
              <ul className="list-disc space-y-1 pl-5 text-muted">
                <li>Portez vos lunettes de protection adaptées au laser.</li>
                <li>Restez devant la machine, la main près de son arrêt d'urgence.</li>
                <li>Rien de sensible ni de réfléchissant sous la tête.</li>
              </ul>
            </>
          ) : (
            <p className="text-muted">Le laser reste éteint pendant tout le trajet.</p>
          )}
          <p className="text-muted">L'origine est le coin avant gauche de la plaque (X0 Y0). Vérifiez que la tête y est positionnée.</p>
          {approx > 0 && <Notice>{approx} pièce(s) sans contour lisible : leur rectangle est tracé à la place.</Notice>}
        </div>
      ),
      go: async () => { await laserDo((a) => a.trace(strokes, spd, withBeam ? power : null)) }
    })
  }

  const askMax = (): void => {
    const x = maxX ?? 400, y = maxY ?? 415
    setPending({
      title: 'Aller au coin opposé ?', confirm: 'Déplacer la tête',
      body: (
        <div className="space-y-3 text-[13px]">
          <p>La tête va se déplacer en <b>X {x} mm, Y {y} mm</b> (coordonnées de travail), à {spd} mm/min.</p>
          <p className="text-muted">Ces coordonnées supposent que l'origine est bien le coin avant gauche de la zone. Si ce n'est pas le cas, la tête peut arriver en butée.</p>
          {settings['20'] !== 1 && <Notice>Les limites logicielles du contrôleur ($20) ne sont pas activées : rien ne l'arrêterait avant la butée.</Notice>}
        </div>
      ),
      go: async () => { await laserDo((a) => a.goTo(x, y, spd)) }
    })
  }

  const askOrigin = (): void => setPending({
    title: 'Définir l’origine ici ?', confirm: 'Définir X0 Y0',
    body: <p className="text-[13px]">La position actuelle de la tête devient <b>X0 Y0</b> : placez-la sur le <b>coin avant gauche</b> de la plaque (bas gauche à l'écran). Tous les tracés et la future découpe partiront de ce point.</p>,
    go: async () => { await laserDo((a) => a.setOrigin()) }
  })

  const off = !connected
  return (
    <Panel
      title="Contrôle laser"
      icon={<Crosshair size={15} className="text-muted" />}
      actions={<span className="flex items-center gap-1.5 text-[11.5px] text-muted"><span className={cx('size-2 rounded-full', ready ? 'bg-accent' : status === 'error' ? 'bg-danger' : status === 'disconnected' ? 'bg-muted' : 'bg-warn')} />{STATUS_LABEL[status]}</span>}
    >
      <div className="space-y-3 px-3.5 pb-3.5 text-[12.5px]">
        {sim && <Notice>SIMULATION : émulateur GRBL de test.</Notice>}
        {off ? (
          <div className="space-y-2">
            <p className="text-muted">Le laser n'est pas connecté.</p>
            <Btn className="w-full" icon={<Plug size={15} />} onClick={() => setScreen('cut')}>Se connecter (écran Découpe)</Btn>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2 rounded-lg border border-line bg-bg/40 px-2.5 py-2 tabular-nums">
              <div><div className="text-[11px] text-muted">Position {work ? 'travail' : 'machine'} X</div><div className="text-[15px] font-semibold">{(work ?? r?.mpos)?.[0].toFixed(2) ?? '—'} <span className="text-[11px] font-normal text-muted">mm</span></div></div>
              <div><div className="text-[11px] text-muted">Position {work ? 'travail' : 'machine'} Y</div><div className="text-[15px] font-semibold">{(work ?? r?.mpos)?.[1].toFixed(2) ?? '—'} <span className="text-[11px] font-normal text-muted">mm</span></div></div>
            </div>

            <div className="flex items-start gap-3">
              <div className="grid grid-cols-3 gap-1">
                <span />
                <Pad label="Arrière (+Y)" disabled={!ready || busy} onClick={() => jog(0, 1)}><ArrowUp size={16} /></Pad>
                <span />
                <Pad label="Gauche (−X)" disabled={!ready || busy} onClick={() => jog(-1, 0)}><ArrowLeft size={16} /></Pad>
                <span className="grid place-items-center text-muted"><Move size={14} /></span>
                <Pad label="Droite (+X)" disabled={!ready || busy} onClick={() => jog(1, 0)}><ArrowRight size={16} /></Pad>
                <span />
                <Pad label="Avant (−Y)" disabled={!ready || busy} onClick={() => jog(0, -1)}><ArrowDown size={16} /></Pad>
                <span />
              </div>
              <div className="min-w-0 flex-1 space-y-2">
                <div><div className="mb-1 text-[11px] text-muted">Pas (mm)</div><div className="flex flex-wrap gap-1">{STEPS.map((v) => <Chip key={v} on={step === v} onClick={() => setStep(v)}>{v}</Chip>)}</div></div>
                <div><div className="mb-1 text-[11px] text-muted">Vitesse (mm/min)</div><div className="flex flex-wrap gap-1">{SPEEDS.map(([n, v]) => <Chip key={v} on={spd === Math.min(v, feedCap)} onClick={() => setSpeed(v)}>{n} {Math.min(v, feedCap)}</Chip>)}</div></div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <Btn icon={<Home size={14} />} disabled={!ready || busy} onClick={() => void run(() => laserDo((a) => a.goTo(0, 0, spd)))} title="Aller à l'origine de travail X0 Y0">Home</Btn>
              <Btn icon={<MapPin size={14} />} disabled={!ready || busy} onClick={askMax} title="Aller au coin opposé de la zone machine">Coin max</Btn>
              <Btn className="col-span-2" icon={<Crosshair size={14} />} disabled={!ready || busy} onClick={askOrigin}>Définir l'origine ici</Btn>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-line px-2.5 py-2">
              <span className="flex items-center gap-2"><Fan size={15} className="text-muted" />
                <span>Air assist<span className="block text-[11px] text-muted">{snap?.airRequested === null || snap?.airRequested === undefined ? 'état inconnu' : airReal === null ? (snap.airRequested ? 'demandé' : 'coupé') : airReal ? 'actif (confirmé)' : snap.airRequested ? 'demandé, non confirmé' : 'coupé'} · M8/M9 non vérifié</span></span>
              </span>
              <Toggle checked={snap?.airRequested ?? false} disabled={busy || tracing || !connected} onChange={(v) => void run(() => laserDo((a) => a.setAir(v)))} />
            </div>

            <div className="space-y-2 rounded-lg border border-line px-2.5 py-2">
              <label className="flex cursor-pointer items-start gap-2">
                <input type="checkbox" checked={beam} disabled={!laserMode || tracing} onChange={(e) => setBeam(e.target.checked)} className="mt-0.5 accent-[#12D6C5]" />
                <span><span className="flex items-center gap-1.5 font-medium"><Eye size={14} /> Faisceau visible (ne grave pas)</span>
                  <span className="block text-[11px] leading-snug text-muted">{laserMode ? 'Le laser s’allume très faiblement pendant le tracé pour voir où il passe.' : 'Indisponible : le mode laser ($32) n’est pas activé sur le contrôleur.'}</span></span>
              </label>
              {beam && (
                <div className="flex items-center gap-1.5 pl-6"><span className="text-[11px] text-muted">Puissance</span>
                  {Array.from({ length: MANUAL.beamMaxPercent }, (_, i) => i + 1).map((p) => <Chip key={p} on={power === p} onClick={() => setPower(p)}>{p} %</Chip>)}
                </div>
              )}
              <div className="grid grid-cols-3 gap-1.5">
                <Btn icon={<Square size={13} />} disabled={!ready || busy} onClick={() => askTrace('sheet')} title="Parcourir le contour de la plaque">Plaque</Btn>
                <Btn icon={<Square size={13} />} disabled={!ready || busy} onClick={() => askTrace('pieces')} title="Parcourir le rectangle englobant les pièces">Pièces</Btn>
                <Btn icon={<Route size={13} />} disabled={!ready || busy} onClick={() => askTrace('contours')} title="Parcourir le contour de chaque pièce">Contours</Btn>
              </div>
              {tracing && <p className="text-[12px] font-medium text-accent">Tracé en cours{snap?.beam ? ` — faisceau ${snap.beam} %` : ' (laser éteint)'}… {snap!.job!.acked}/{snap!.job!.total}</p>}
            </div>

            <Btn variant="danger" className="w-full" icon={<OctagonX size={15} />} disabled={!connected} onClick={() => void run(() => laserDo((a) => a.stop()))} title="Gel du mouvement puis réinitialisation du contrôleur">Arrêt logiciel</Btn>
            {snap?.lastError && <Notice tone="danger">{snap.lastError}</Notice>}
            <p className="text-[11px] leading-snug text-muted">L'arrêt logiciel n'est pas un arrêt d'urgence : gardez l'arrêt d'urgence de la machine à portée. Lunettes de protection obligatoires, ne laissez jamais le laser sans surveillance.</p>
          </>
        )}
      </div>

      {pending && (
        <Modal title={pending.title} onClose={() => setPending(null)}>
          {pending.body}
          <div className="mt-5 flex justify-end gap-2">
            <Btn onClick={() => setPending(null)}>Annuler</Btn>
            <Btn variant={pending.danger ? 'danger' : 'primary'} onClick={() => { const p = pending; setPending(null); void run(async () => { await p.go(); return true }) }}>{pending.confirm}</Btn>
          </div>
        </Modal>
      )}
    </Panel>
  )
}

function Pad({ children, label, disabled, onClick }: { children: ReactNode; label: string; disabled?: boolean; onClick: () => void }): JSX.Element {
  return (
    <button title={label} aria-label={label} disabled={disabled} onClick={onClick} className="grid size-9 place-items-center rounded-lg border border-line bg-panel2 transition-colors hover:border-accent/60 active:bg-[#232a34] disabled:opacity-40">
      {children}
    </button>
  )
}
