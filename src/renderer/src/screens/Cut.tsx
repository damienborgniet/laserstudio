import { Camera, Crosshair, Home, Maximize2, Pause, SlidersHorizontal, Square, TriangleAlert, Timer, Hourglass, Zap, Gauge, Layers, Box, Plug, PlugZap, RefreshCw, Usb } from 'lucide-react'
import { STATUS_LABEL } from '@shared/laser'
import { useStore } from '@/store'
import { useLaser } from '@/lib/laser'
import { GcodePreview } from '@/components/GcodePreview'
import { Badge, Btn, cx, IconBtn, Notice, Panel } from '@/components/ui'
import { useState } from 'react'

/**
 * Écran de pilotage — phase 1 : AUCUNE connexion réelle.
 * Les chiffres du tableau de bord sont fictifs (marqués comme tels) ; toutes les commandes machine sont désactivées
 * tant que la communication USB (phase 6) et le moteur G-code (phase 7) ne sont pas développés.
 */
export function Cut(): JSX.Element {
  const [tab, setTab] = useState<'camera' | 'gcode'>('camera')
  const machineStatus = useLaser((l) => l.snap?.status ?? 'disconnected')
  return (
    <div className="flex h-full flex-col gap-3 p-3">
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_340px] gap-3">
        <Panel className="flex min-h-0 flex-col p-3">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex gap-1 rounded-lg border border-line bg-bg/60 p-1">
              {([['camera', 'Caméra', <Camera size={15} />], ['gcode', 'Aperçu (G-code)', <Layers size={15} />]] as const).map(([id, label, icon]) => (
                <button key={id} onClick={() => setTab(id)} className={cx('flex h-7 items-center gap-1.5 rounded-md px-3 text-[12.5px] transition-colors', tab === id ? 'bg-accent text-[#06201d] font-semibold' : 'text-muted hover:text-ink')}>{icon}{label}</button>
              ))}
            </div>
            <div className="flex gap-1">
              <IconBtn disabled title="Capture — phase 8" aria-label="Capture"><Camera size={16} /></IconBtn>
              <IconBtn disabled title="Réglages caméra — phase 8" aria-label="Réglages"><SlidersHorizontal size={16} /></IconBtn>
              <IconBtn disabled title="Plein écran — phase 8" aria-label="Plein écran"><Maximize2 size={16} /></IconBtn>
            </div>
          </div>
          {tab === 'gcode' ? <GcodePreview /> : (
            <div className="relative grid min-h-0 flex-1 place-items-center overflow-hidden rounded-lg border border-line bg-[#0f1318]">
              {['left-3 top-3 border-l-2 border-t-2', 'right-3 top-3 border-r-2 border-t-2', 'left-3 bottom-3 border-l-2 border-b-2', 'right-3 bottom-3 border-r-2 border-b-2'].map((c) => (
                <span key={c} className={cx('absolute size-7 border-accent/80', c)} />
              ))}
              <div className="text-center">
                <Camera size={34} className="mx-auto mb-3 text-muted" />
                <p className="font-medium">Aucune caméra active</p>
                <p className="mt-1 text-[12px] text-muted">La caméra USB sera disponible en phase 8.</p>
              </div>
            </div>
            )}
          <div className="mt-3 grid grid-cols-4 gap-3">
            <Btn disabled icon={<Crosshair size={16} />} title="Disponible avec la communication USB (phase 6)">Positionner</Btn>
            <Btn disabled icon={<Home size={16} />} title="Phase 6">Origine</Btn>
            <Btn disabled icon={<Pause size={16} />} title="Phase 9">Pause</Btn>
            <Btn variant="danger" disabled icon={<Square size={15} className="fill-current" />} title="Phase 9">Arrêter</Btn>
          </div>
        </Panel>

        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto">
        <MachinePanel />
        <Panel title="Découpe en cours" actions={<Badge>DONNÉES FICTIVES</Badge>} className="flex min-h-0 flex-col">
          <div className="px-4 pb-4">
            <p className="-mt-1 mb-3 text-[12.5px] text-muted">Porte-clés papillons (exemple)</p>
            <div className="flex items-center gap-4">
              <Ring pct={68} />
              <div className="space-y-4">
                <Time icon={<Timer size={16} className="text-accent" />} label="Temps écoulé" value="04:32" />
                <Time icon={<Hourglass size={16} className="text-accent" />} label="Temps restant (estimé)" value="02:08" />
              </div>
            </div>
            <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-bg"><div className="h-full w-[68%] rounded-full bg-accent" /></div>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Stat icon={<Box size={14} />} k="Matériau" v="Contreplaqué 3 mm" />
              <Stat icon={<Layers size={14} />} k="Passe" v="1 / 1" />
              <Stat icon={<Zap size={14} />} k="Puissance" v="100 %" />
              <Stat icon={<Gauge size={14} />} k="Vitesse" v="400 mm/min" />
            </div>
            <p className="mt-3 text-[11.5px] leading-snug text-muted">Le temps restant sera une <strong className="text-ink">estimation</strong> calculée sur le parcours ; le temps écoulé sera une mesure.</p>
          </div>
          <div className="mt-auto border-t border-line px-4 py-3 text-[12.5px]"><span className="text-muted">État machine :</span> <span className="font-medium">{STATUS_LABEL[machineStatus]}</span></div>
        </Panel>
        </div>
      </div>

      <div className="flex items-center gap-2.5 rounded-lg border border-warn/50 bg-warn/10 px-4 py-2.5 text-[13px] text-[#f6c08f]" role="alert">
        <TriangleAlert size={18} className="shrink-0 text-warn" />
        Ne jamais laisser le laser fonctionner sans surveillance. La caméra ne remplace pas une surveillance humaine.
      </div>
    </div>
  )
}

/** Connexion réelle à la machine : ports série, état, informations lues sur le contrôleur. */
function MachinePanel(): JSX.Element {
  const { snap, ports, selected, busy, refresh, select, connect, disconnect } = useLaser()
  const machine = useStore((s) => s.machine)
  const status = snap?.status ?? 'disconnected'
  const connected = snap?.connection === 'connected'
  const settings = snap?.info?.settings ?? {}
  const warnings = [...(snap?.warnings ?? [])]
  const tx = settings['130'], ty = settings['131']
  if (connected && tx !== undefined && ty !== undefined && (Math.abs(tx - machine.width) > 1 || Math.abs(ty - machine.height) > 1)) {
    warnings.push(`La course du contrôleur (${tx} × ${ty} mm) diffère de la zone machine réglée (${machine.width} × ${machine.height} mm) : corrigez les paramètres.`)
  }
  const sim = snap?.port?.simulated || (!connected && ports.find((p) => p.path === selected)?.simulated)
  const pos = snap?.report?.mpos
  return (
    <Panel title="Machine" icon={<Usb size={15} className="text-muted" />} actions={<span className="flex items-center gap-1.5 text-[12px]"><span className={cx('size-2 rounded-full', status === 'ready' || status === 'running' ? 'bg-accent' : status === 'error' ? 'bg-danger' : status === 'disconnected' ? 'bg-muted' : 'bg-warn')} />{STATUS_LABEL[status]}</span>}>
      <div className="space-y-2.5 px-3.5 pb-3.5 text-[12.5px]">
        {sim && <Notice>SIMULATION : réponses d'un émulateur GRBL de test, pas celles du Falcon 2.</Notice>}
        <div className="flex gap-1.5">
          <select
            value={selected}
            disabled={connected || busy || snap?.connection === 'connecting'}
            onChange={(e) => select(e.target.value)}
            aria-label="Port série"
            className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-bg/60 px-2 text-[12.5px] outline-none focus:border-accent disabled:opacity-60"
          >
            {ports.length === 0 && <option value="">Aucun port détecté</option>}
            {ports.map((p) => <option key={p.path} value={p.path}>{p.path} — {p.label}</option>)}
          </select>
          <IconBtn className="size-9 border border-line" disabled={connected || busy} onClick={() => void refresh()} title="Actualiser les ports" aria-label="Actualiser les ports"><RefreshCw size={15} /></IconBtn>
        </div>
        {connected ? (
          <Btn className="w-full" icon={<Plug size={15} />} loading={busy} onClick={() => void disconnect()}>Déconnecter</Btn>
        ) : (
          <Btn variant="primary" className="w-full" icon={<PlugZap size={15} />} loading={busy || snap?.connection === 'connecting'} disabled={!selected} onClick={() => void connect()}>Connecter</Btn>
        )}
        {ports.length > 0 && !connected && !sim && <p className="text-[11.5px] leading-snug text-muted">Choisissez le port du laser (USB). Les ports « Bluetooth » ne sont pas le laser. Fermez LightBurn avant de connecter.</p>}
        {snap?.lastError && snap.connection === 'error' && <Notice tone="danger">{snap.lastError}</Notice>}
        {connected && snap?.info && (
          <dl className="space-y-1 border-t border-line pt-2.5">
            <Row k="Contrôleur" v={snap.info.banner ?? 'bannière non reçue'} />
            <Row k="Firmware" v={snap.info.version.find((l) => l.startsWith('[VER:'))?.replace(/^\[VER:|:?\]$/g, '') ?? 'non indiqué'} />
            <Row k="Course ($130/$131)" v={tx !== undefined && ty !== undefined ? `${tx} × ${ty} mm` : 'non lue'} />
            <Row k="Mode laser ($32)" v={settings['32'] === 1 ? 'activé' : settings['32'] === 0 ? 'DÉSACTIVÉ' : 'non lu'} />
            <Row k="Puissance max ($30)" v={settings['30'] !== undefined ? String(settings['30']) : 'non lue'} />
            <Row k="Position" v={pos ? `X ${pos[0].toFixed(2)}  Y ${pos[1].toFixed(2)} mm` : '—'} />
          </dl>
        )}
        {warnings.map((w) => <Notice key={w}>{w}</Notice>)}
        {snap && snap.log.length > 0 && (
          <details className="border-t border-line pt-2 text-[11.5px] text-muted">
            <summary className="cursor-pointer select-none hover:text-ink">Journal des échanges ({snap.log.length})</summary>
            <ul className="mt-1.5 max-h-32 space-y-0.5 overflow-y-auto font-mono text-[11px]">
              {snap.log.slice(-30).map((l, i) => <li key={i} className={cx(l.dir === '!' && 'text-danger', l.dir === '>' && 'text-accent')}>{l.dir} {l.text}</li>)}
            </ul>
          </details>
        )}
      </div>
    </Panel>
  )
}
const Row = ({ k, v }: { k: string; v: string }): JSX.Element => (
  <div className="flex items-baseline justify-between gap-3"><dt className="shrink-0 text-muted">{k}</dt><dd className="truncate text-right font-medium tabular-nums" title={v}>{v}</dd></div>
)

function Ring({ pct }: { pct: number }): JSX.Element {
  const r = 52
  const c = 2 * Math.PI * r
  return (
    <svg viewBox="0 0 130 130" className="size-[130px] shrink-0 -rotate-90" aria-label={`Progression ${pct} %`}>
      <circle cx="65" cy="65" r={r} fill="none" stroke="#2a323d" strokeWidth="9" />
      <circle cx="65" cy="65" r={r} fill="none" stroke="#12D6C5" strokeWidth="9" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} style={{ filter: 'drop-shadow(0 0 6px rgba(18,214,197,.5))' }} />
      <text x="65" y="65" transform="rotate(90 65 65)" textAnchor="middle" dominantBaseline="central" fill="#F3F5F7" fontSize="27" fontWeight="600">{pct} %</text>
    </svg>
  )
}
const Time = ({ icon, label, value }: { icon: JSX.Element; label: string; value: string }): JSX.Element => (
  <div className="flex items-center gap-2.5">{icon}<div><div className="text-[11.5px] text-muted">{label}</div><div className="text-[19px] font-semibold tabular-nums leading-tight">{value}</div></div></div>
)
const Stat = ({ icon, k, v }: { icon: JSX.Element; k: string; v: string }): JSX.Element => (
  <div className="rounded-lg border border-line bg-panel2/60 p-2.5"><div className="mb-0.5 flex items-center gap-1.5 text-[11.5px] text-muted">{icon}{k}</div><div className="font-medium">{v}</div></div>
)
