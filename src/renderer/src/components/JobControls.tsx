import { useMemo, useState } from 'react'
import { Crosshair, Home, Pause, Play, Square } from 'lucide-react'
import { STATUS_LABEL } from '@shared/laser'
import { useLaser, laserDo } from '@/lib/laser'
import type { Program } from '@/lib/gcode/useProgram'
import { Btn } from './ui'

const FRAME_FEED = 3000 // mm/min, laser éteint

/** Commandes visuelles : lancer (avec confirmation), positionner, origine, pause / reprise, arrêt. */
export function JobControls({ program, onLaunch }: { program: Program; onLaunch: () => void }): JSX.Element {
  const snap = useLaser((l) => l.snap)
  const [busy, setBusy] = useState<'frame' | 'origin' | null>(null)
  const status = snap?.status ?? 'disconnected'
  const connected = snap?.connection === 'connected'
  const running = !!snap?.job?.running
  const paused = running && !!snap?.job?.paused
  const ready = connected && status === 'ready' && !running

  // Cadre du travail : rectangle englobant de tous les tracés de gravure et de découpe.
  const frame = useMemo(() => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const s of program.res.segments) {
      if (s.kind === 'rapid') continue
      x0 = Math.min(x0, s.x0, s.x1); x1 = Math.max(x1, s.x0, s.x1)
      y0 = Math.min(y0, s.y0, s.y1); y1 = Math.max(y1, s.y0, s.y1)
    }
    return Number.isFinite(x0) ? { x0, y0, x1, y1 } : null
  }, [program.res.segments])

  const launchReason = !connected ? 'Connectez le laser (panneau Machine).'
    : running ? 'Un travail est déjà en cours.'
    : status !== 'ready' ? `La machine n'est pas prête : ${STATUS_LABEL[status]}.`
    : program.pending ? 'Préparation des photos en cours.'
    : !program.ok ? (program.problems[0] ?? 'Aucun parcours à découper.')
    : null

  const doFrame = async (): Promise<void> => {
    if (!frame) return
    setBusy('frame')
    await laserDo((api) => api.trace([[[frame.x0, frame.y0], [frame.x1, frame.y0], [frame.x1, frame.y1], [frame.x0, frame.y1], [frame.x0, frame.y0]]], FRAME_FEED, null))
    setBusy(null)
  }
  const doOrigin = async (): Promise<void> => {
    setBusy('origin')
    await laserDo((api) => api.goTo(0, 0, FRAME_FEED))
    setBusy(null)
  }

  return (
    <div className="mt-3 space-y-2.5">
      <Btn variant="primary" className="h-11 w-full text-[14px]" icon={<Play size={17} className="fill-current" />} disabled={launchReason !== null} title={launchReason ?? 'Récapitulatif et confirmation avant tout départ'} onClick={onLaunch}>
        Lancer la découpe…
      </Btn>
      {launchReason && !running && <p className="-mt-1 text-[11.5px] text-muted">{launchReason}</p>}
      <div className="grid grid-cols-4 gap-3">
        <Btn disabled={!ready || !frame} loading={busy === 'frame'} icon={<Crosshair size={16} />} title={!ready ? 'Laser prêt requis' : !frame ? 'Aucun parcours' : 'Parcourt le cadre du travail, laser éteint'} onClick={() => void doFrame()}>Positionner</Btn>
        <Btn disabled={!ready} loading={busy === 'origin'} icon={<Home size={16} />} title={ready ? 'Aller à X0 Y0, laser éteint' : 'Laser prêt requis'} onClick={() => void doOrigin()}>Origine</Btn>
        {paused ? (
          <Btn variant="primary" icon={<Play size={16} className="fill-current" />} title="Reprendre le travail" onClick={() => void laserDo((api) => api.resume())}>Reprendre</Btn>
        ) : (
          <Btn disabled={!running} icon={<Pause size={16} />} title={running ? 'Geler l\'avance (le laser s\'arrête avec le mouvement)' : 'Aucun travail en cours'} onClick={() => void laserDo((api) => api.pause())}>Pause</Btn>
        )}
        <Btn variant="danger" disabled={!connected} icon={<Square size={15} className="fill-current" />} title="Arrêt logiciel immédiat : gèle puis réinitialise le contrôleur" onClick={() => void laserDo((api) => api.stop())}>Arrêter</Btn>
      </div>
      <p className="text-[11.5px] leading-snug text-muted">« Arrêter » est un arrêt logiciel : il n'est <strong className="text-ink">pas</strong> un arrêt d'urgence. Gardez l'arrêt d'urgence de la machine à portée de main.</p>
    </div>
  )
}
