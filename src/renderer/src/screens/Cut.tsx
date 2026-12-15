import { Camera, Layers, Plug, PlugZap, RefreshCw, Usb, TriangleAlert } from 'lucide-react'
import { STATUS_LABEL } from '@shared/laser'
import { useStore } from '@/store'
import { useLaser } from '@/lib/laser'
import { GcodePreview } from '@/components/GcodePreview'
import { JobPanel } from '@/components/JobPanel'
import { JobControls } from '@/components/JobControls'
import { LaunchDialog } from '@/components/LaunchDialog'
import { useProgram } from '@/lib/gcode/useProgram'
import { CameraView } from '@/components/CameraView'
import { Btn, cx, IconBtn, Notice, Panel } from '@/components/ui'
import { useState } from 'react'

/**
 * Écran de pilotage : connexion, aperçu du parcours, caméra, lancement confirmé, pause / reprise / arrêt et suivi du travail.
 * Rien ne démarre sans confirmation explicite (voir LaunchDialog).
 */
export function Cut(): JSX.Element {
  const [tab, setTab] = useState<'camera' | 'gcode'>('camera')
  const [launch, setLaunch] = useState(false)
  const program = useProgram()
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
          </div>
          {tab === 'gcode' ? <GcodePreview program={program} /> : <CameraView />}
          <JobControls program={program} onLaunch={() => setLaunch(true)} />
        </Panel>

        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto">
        <MachinePanel />
        <JobPanel program={program} />
        </div>
      </div>

      {launch && <LaunchDialog program={program} onClose={() => setLaunch(false)} />}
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
