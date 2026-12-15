import { Box, Gauge, Hourglass, Layers, Timer, Zap } from 'lucide-react'
import { STATUS_LABEL } from '@shared/laser'
import type { ActiveProfile } from '@shared/projects'
import { useStore } from '@/store'
import { useLaser } from '@/lib/laser'
import type { Program } from '@/lib/gcode/useProgram'
import { Badge, Notice, Panel } from './ui'

const pad = (n: number): string => String(n).padStart(2, '0')
/** Durée en mm:ss (ou h:mm:ss). */
export const fmtClock = (ms: number): string => {
  const s = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60)
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`
}

/** Réglages affichés : ceux de la découpe, ceux de la gravure, ou les deux, selon ce que contient le programme. */
function settingsOf(profile: ActiveProfile | null, program: Program): { material: string; passes: string; power: string; speed: string } {
  if (!profile) return { material: '—', passes: '—', power: '—', speed: '—' }
  const c = profile.profile.cutting, e = profile.profile.engraving
  const cut = program.res.stats.cutShapes > 0, eng = program.res.stats.engraveShapes > 0
  const material = `${profile.materialName} ${profile.thicknessMm} mm`
  if (cut && eng) return { material, passes: `Découpe ${c.passes} · gravure ${e.passes}`, power: `${c.power} % · gravure ${e.power} %`, speed: `${c.speed} · gravure ${e.speed} mm/min` }
  if (eng) return { material, passes: String(e.passes), power: `${e.power} %`, speed: `${e.speed} mm/min` }
  return { material, passes: String(c.passes), power: `${c.power} %`, speed: `${c.speed} mm/min` }
}

/**
 * Tableau de bord de la découpe. Le temps écoulé est une MESURE ; l'avancement et le temps restant sont des ESTIMATIONS
 * (d'après le parcours et le rythme observé) : l'interface le dit.
 */
export function JobPanel({ program }: { program: Program }): JSX.Element {
  const snap = useLaser((l) => l.snap)
  const project = useStore((s) => s.project)
  const profile = useStore((s) => s.activeProfile)
  const job = snap?.job ?? null
  const status = snap?.status ?? 'disconnected'
  const st = settingsOf(profile, program)
  const pct = job ? Math.round(job.fraction * 100) : 0
  const title = !job ? 'Découpe' : job.running ? (job.paused ? 'Découpe en pause' : 'Découpe en cours') : job.ended === 'done' ? 'Découpe terminée' : job.ended === 'stopped' ? 'Découpe arrêtée' : 'Découpe interrompue'
  const planned = program.ok ? program.res.stats.estSeconds : 0
  return (
    <Panel title={title} actions={job?.running && job.pace !== null ? <Badge tone="muted">rythme observé ×{job.pace.toFixed(2)}</Badge> : undefined} className="flex min-h-0 flex-col">
      <div className="px-4 pb-4">
        <p className="-mt-1 mb-3 truncate text-[12.5px] text-muted" title={project.name}>{project.name || 'Sans titre'}</p>
        <div className="flex items-center gap-4">
          <Ring pct={pct} dim={!job} />
          <div className="space-y-4">
            <Time icon={<Timer size={16} className="text-accent" />} label="Temps écoulé (mesuré)" value={job ? fmtClock(job.elapsedMs) : '--:--'} />
            {job ? (
              <Time icon={<Hourglass size={16} className="text-accent" />} label="Temps restant (estimé)" value={job.ended ? (job.ended === 'done' ? '00:00' : '--:--') : job.estRemainingS === null ? '--:--' : `≈ ${fmtClock(job.estRemainingS * 1000)}`} />
            ) : (
              <Time icon={<Hourglass size={16} className="text-accent" />} label="Durée prévue (estimée)" value={planned ? `≈ ${fmtClock(planned * 1000)}` : '--:--'} />
            )}
          </div>
        </div>
        <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-bg"><div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${pct}%` }} /></div>
        <p className="mt-1.5 text-[11.5px] text-muted">{job ? `Avancement estimé : ${job.executed.toLocaleString('fr-FR')} / ${job.total.toLocaleString('fr-FR')} lignes de G-code` : program.ok ? `${program.res.stats.lineCount.toLocaleString('fr-FR')} lignes de G-code prêtes` : 'Aucun travail en cours.'}</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Stat icon={<Box size={14} />} k="Matériau" v={st.material} />
          <Stat icon={<Layers size={14} />} k="Passes" v={st.passes} />
          <Stat icon={<Zap size={14} />} k="Puissance" v={st.power} />
          <Stat icon={<Gauge size={14} />} k="Vitesse" v={st.speed} />
        </div>
        {job?.ended === 'error' && snap?.lastError && <div className="mt-3"><Notice tone="danger">{snap.lastError}</Notice></div>}
        {job?.ended === 'stopped' && <div className="mt-3"><Notice>Arrêtée par l'utilisateur. Vérifiez la machine et la pièce avant toute reprise : le travail ne peut pas être repris là où il s'est arrêté.</Notice></div>}
        <p className="mt-3 text-[11.5px] leading-snug text-muted">Le temps écoulé est une <strong className="text-ink">mesure</strong> ; l'avancement et le temps restant sont des <strong className="text-ink">estimations</strong> calculées sur le parcours et le rythme observé.</p>
      </div>
      <div className="mt-auto border-t border-line px-4 py-3 text-[12.5px]"><span className="text-muted">État machine :</span> <span className="font-medium">{STATUS_LABEL[status]}</span></div>
    </Panel>
  )
}

function Ring({ pct, dim }: { pct: number; dim: boolean }): JSX.Element {
  const r = 52
  const c = 2 * Math.PI * r
  return (
    <svg viewBox="0 0 130 130" className="size-[130px] shrink-0 -rotate-90" role="img" aria-label={`Avancement estimé ${pct} %`} style={{ opacity: dim ? 0.45 : 1 }}>
      <circle cx="65" cy="65" r={r} fill="none" stroke="#2a323d" strokeWidth="9" />
      <circle cx="65" cy="65" r={r} fill="none" stroke="#12D6C5" strokeWidth="9" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} style={{ filter: dim ? 'none' : 'drop-shadow(0 0 6px rgba(18,214,197,.5))', transition: 'stroke-dashoffset .3s' }} />
      <text x="65" y="65" transform="rotate(90 65 65)" textAnchor="middle" dominantBaseline="central" fill="#F3F5F7" fontSize="27" fontWeight="600">{pct} %</text>
    </svg>
  )
}
const Time = ({ icon, label, value }: { icon: JSX.Element; label: string; value: string }): JSX.Element => (
  <div className="flex items-center gap-2.5">{icon}<div><div className="text-[11.5px] text-muted">{label}</div><div className="text-[19px] font-semibold tabular-nums leading-tight">{value}</div></div></div>
)
const Stat = ({ icon, k, v }: { icon: JSX.Element; k: string; v: string }): JSX.Element => (
  <div className="rounded-lg border border-line bg-panel2/60 p-2.5"><div className="mb-0.5 flex items-center gap-1.5 text-[11.5px] text-muted">{icon}{k}</div><div className="text-[12.5px] font-medium leading-snug">{v}</div></div>
)
