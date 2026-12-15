import { useEffect, useState } from 'react'
import { AlertOctagon } from 'lucide-react'
import type { PreparedJob } from '@shared/laser'
import { useStore } from '@/store'
import { laserRun } from '@/lib/laser'
import type { Program } from '@/lib/gcode/useProgram'
import { Btn, Modal, Notice } from './ui'

const fmtTime = (s: number): string => {
  const m = Math.round(s / 60)
  return m < 1 ? `${Math.round(s)} s` : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`
}

const CHECKS = [
  "Le matériau est en place et fixé, et l'origine (X0 Y0) est bien positionnée sur la plaque.",
  "La zone est dégagée ; l'extraction des fumées, l'air assist éventuel et les protections (lunettes, capot) sont en place.",
  "Je reste devant la machine pendant toute la découpe, avec un moyen d'arrêt d'urgence à portée de main."
]

/**
 * Confirmation avant tout départ. À l'ouverture, le serveur valide le programme (barrière de sécurité) et le mémorise :
 * ce qui est confirmé ici est exactement ce qui sera lancé. Rien ne démarre sans les trois cases cochées et un clic.
 */
export function LaunchDialog({ program, onClose }: { program: Program; onClose: () => void }): JSX.Element {
  const project = useStore((s) => s.project)
  const profile = useStore((s) => s.activeProfile)
  const notify = useStore((s) => s.notify)
  const [prep, setPrep] = useState<PreparedJob | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [checks, setChecks] = useState<boolean[]>(CHECKS.map(() => false))
  const [starting, setStarting] = useState(false)

  useEffect(() => {
    let alive = true
    const api = window.atelier?.laser
    if (!api) { setErr('Le pilotage du laser n\'est disponible que dans l\'application.'); return }
    void laserRun(() => api.prepareJob(program.res.lines)).then((r) => {
      if (!alive) return
      if (r.ok) setPrep(r.value)
      else setErr(r.message)
    })
    return () => { alive = false }
    // Le programme est figé pendant que la fenêtre est ouverte : on ne revalide pas à chaque rendu.
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const go = async (): Promise<void> => {
    const api = window.atelier?.laser
    if (!api || !prep) return
    setStarting(true)
    const r = await laserRun(() => api.startPrepared(prep.token))
    setStarting(false)
    if (r.ok) {
      notify('info', 'Découpe lancée.')
      onClose()
    } else {
      setErr(r.message)
      setPrep(null)
    }
  }

  const stats = program.res.stats
  const c = profile?.profile.cutting, e = profile?.profile.engraving
  const row = (k: string, v: string): JSX.Element => (
    <div className="flex items-baseline justify-between gap-3"><dt className="shrink-0 text-muted">{k}</dt><dd className="text-right font-medium tabular-nums">{v}</dd></div>
  )
  const allChecked = checks.every(Boolean)
  const warnings = [...program.res.warnings, ...(prep?.warnings ?? [])]
  return (
    <Modal title="Lancer la découpe ?" onClose={onClose}>
      <div className="max-h-[68vh] space-y-3.5 overflow-y-auto pr-1 text-[12.5px]">
        <dl className="space-y-1 rounded-lg border border-line bg-bg/40 p-3">
          {row('Projet', project.name || 'Sans titre')}
          {row('Matériau', profile ? `${profile.materialName} · ${profile.thicknessMm} mm` : '—')}
          {row('Pièces', `${stats.cutShapes} à découper${stats.engraveShapes ? ` · ${stats.engraveShapes} à graver` : ''}`)}
          {stats.cutShapes > 0 && c && row('Découpe', `${c.power} % · ${c.speed} mm/min · ${c.passes} passe${c.passes > 1 ? 's' : ''}${c.airAssist ? ' · air assist' : ''}`)}
          {stats.engraveShapes > 0 && e && row('Gravure', `${e.power} % · ${e.speed} mm/min · ${e.passes} passe${e.passes > 1 ? 's' : ''}`)}
          {row('Durée prévue (estimation)', prep ? `≈ ${fmtTime(prep.estSeconds)}` : stats.estSeconds ? `≈ ${fmtTime(stats.estSeconds)}` : '—')}
          {row('Lignes de G-code', (prep?.lines ?? stats.lineCount).toLocaleString('fr-FR'))}
        </dl>

        {!prep && !err && <p className="text-muted">Vérification du programme par la barrière de sécurité…</p>}
        {err && <Notice tone="danger">{err}</Notice>}
        {warnings.map((w) => <Notice key={w}>{w}</Notice>)}

        {prep && (
          <fieldset className="space-y-2">
            <legend className="mb-1.5 font-semibold">Avant de démarrer, confirmez :</legend>
            {CHECKS.map((t, i) => (
              <label key={t} className="flex cursor-pointer items-start gap-2.5 leading-snug">
                <input type="checkbox" checked={checks[i]} onChange={(ev) => setChecks(checks.map((v, k) => (k === i ? ev.target.checked : v)))} className="mt-0.5 accent-[#12D6C5]" />
                <span>{t}</span>
              </label>
            ))}
          </fieldset>
        )}
        <p className="flex items-start gap-2 rounded-lg border border-warn/40 bg-warn/10 p-2.5 text-[11.5px] leading-snug text-[#f6c08f]">
          <AlertOctagon size={15} className="mt-0.5 shrink-0 text-warn" />
          Ne jamais laisser le laser fonctionner sans surveillance. La caméra ne remplace pas une surveillance humaine. Le bouton « Arrêter » est un arrêt logiciel, pas un arrêt d'urgence.
        </p>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Btn onClick={onClose} autoFocus>Annuler</Btn>
        <Btn variant="primary" disabled={!prep || !allChecked} loading={starting} onClick={() => void go()}>Démarrer la découpe</Btn>
      </div>
    </Modal>
  )
}
