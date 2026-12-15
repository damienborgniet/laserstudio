import { Camera, Crosshair, Home, Maximize2, Pause, SlidersHorizontal, Square, TriangleAlert, Timer, Hourglass, Zap, Gauge, Layers, Box } from 'lucide-react'
import { Badge, Btn, cx, IconBtn, Panel } from '@/components/ui'
import { useState } from 'react'

/**
 * Écran de pilotage — phase 1 : AUCUNE connexion réelle.
 * Les chiffres du tableau de bord sont fictifs (marqués comme tels) ; toutes les commandes machine sont désactivées
 * tant que la communication USB (phase 6) et le moteur G-code (phase 7) ne sont pas développés.
 */
export function Cut(): JSX.Element {
  const [tab, setTab] = useState<'camera' | 'gcode'>('camera')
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
          <div className="relative grid min-h-0 flex-1 place-items-center overflow-hidden rounded-lg border border-line bg-[#0f1318]">
            {['left-3 top-3 border-l-2 border-t-2', 'right-3 top-3 border-r-2 border-t-2', 'left-3 bottom-3 border-l-2 border-b-2', 'right-3 bottom-3 border-r-2 border-b-2'].map((c) => (
              <span key={c} className={cx('absolute size-7 border-accent/80', c)} />
            ))}
            <div className="text-center">
              <Camera size={34} className="mx-auto mb-3 text-muted" />
              <p className="font-medium">{tab === 'camera' ? 'Aucune caméra active' : 'Aucun parcours généré'}</p>
              <p className="mt-1 text-[12px] text-muted">{tab === 'camera' ? 'La caméra USB sera disponible en phase 8.' : "L'aperçu du G-code sera disponible en phase 7."}</p>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-4 gap-3">
            <Btn disabled icon={<Crosshair size={16} />} title="Disponible avec la communication USB (phase 6)">Positionner</Btn>
            <Btn disabled icon={<Home size={16} />} title="Phase 6">Origine</Btn>
            <Btn disabled icon={<Pause size={16} />} title="Phase 9">Pause</Btn>
            <Btn variant="danger" disabled icon={<Square size={15} className="fill-current" />} title="Phase 9">Arrêter</Btn>
          </div>
        </Panel>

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
          <div className="mt-auto border-t border-line px-4 py-3 text-[12.5px]"><span className="text-muted">État machine :</span> <span className="font-medium">Déconnectée</span></div>
        </Panel>
      </div>

      <div className="flex items-center gap-2.5 rounded-lg border border-warn/50 bg-warn/10 px-4 py-2.5 text-[13px] text-[#f6c08f]" role="alert">
        <TriangleAlert size={18} className="shrink-0 text-warn" />
        Ne jamais laisser le laser fonctionner sans surveillance. La caméra ne remplace pas une surveillance humaine.
      </div>
    </div>
  )
}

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
