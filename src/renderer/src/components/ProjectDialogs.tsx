import { useEffect, useState } from 'react'
import type { RecoveryFile } from '@shared/projects'
import { useStore } from '@/store'
import { pcall, restoreRecovery, saveProject, saveProjectAs } from '@/lib/projects'
import { useProjectUi } from '@/lib/projectUi'
import { Btn, Modal, Notice } from './ui'

/** Dialogues liés aux projets : récupération au démarrage, modifications non enregistrées, « enregistrer sous ». */
export function ProjectDialogs(): JSX.Element {
  const [recovery, setRecovery] = useState<RecoveryFile | null>(null)
  const { saveAsOpen, openSaveAs, pending, setPending } = useProjectUi()
  const projectName = useStore((s) => s.project.name)

  useEffect(() => {
    void window.atelier?.projects.readRecovery().then((r) => setRecovery(r)).catch(() => undefined)
  }, [])

  return (
    <>
      {recovery && (
        <Modal title="Récupérer le travail non enregistré ?" onClose={() => undefined}>
          <p className="text-[13px] leading-relaxed text-muted">
            Laser Studio s'est fermé avant d'enregistrer « <span className="text-ink">{recovery.doc.name}</span> » ({recovery.doc.elements.length} élément{recovery.doc.elements.length > 1 ? 's' : ''},
            copie du {new Date(recovery.savedAt).toLocaleString('fr-FR')}).
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <Btn onClick={() => (void pcall('clearRecovery'), setRecovery(null))}>Ignorer</Btn>
            <Btn variant="primary" onClick={() => (restoreRecovery(recovery), setRecovery(null))}>Récupérer</Btn>
          </div>
        </Modal>
      )}

      {pending && (
        <Modal title="Modifications non enregistrées" onClose={() => setPending(null)}>
          <p className="text-[13px] text-muted">« <span className="text-ink">{projectName}</span> » a des modifications non enregistrées.</p>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <Btn onClick={() => setPending(null)}>Annuler</Btn>
            <Btn onClick={() => { const a = pending; setPending(null); a() }}>Ne pas enregistrer</Btn>
            <Btn variant="primary" onClick={async () => { const a = pending; setPending(null); if (await saveProject()) a() }}>Enregistrer</Btn>
          </div>
        </Modal>
      )}

      {saveAsOpen && <SaveAs initial={projectName} onClose={() => openSaveAs(false)} />}
    </>
  )
}

function SaveAs({ initial, onClose }: { initial: string; onClose: () => void }): JSX.Element {
  const [name, setName] = useState(initial)
  const [busy, setBusy] = useState(false)
  const submit = async (): Promise<void> => {
    if (!name.trim()) return
    setBusy(true)
    if (await saveProjectAs(name)) onClose()
    else setBusy(false)
  }
  return (
    <Modal title="Enregistrer sous" onClose={onClose}>
      <label className="text-[12px] text-muted">Nom du projet</label>
      <input
        autoFocus
        maxLength={120}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && void submit()}
        className="mt-1 h-9 w-full rounded-lg border border-line bg-bg/60 px-3 text-[13px] outline-none focus:border-accent"
      />
      <div className="mt-3"><Notice>Une copie indépendante est créée ; le projet actuel reste tel qu'il était.</Notice></div>
      <div className="mt-4 flex justify-end gap-2">
        <Btn onClick={onClose}>Annuler</Btn>
        <Btn variant="primary" loading={busy} disabled={!name.trim()} onClick={() => void submit()}>Enregistrer</Btn>
      </div>
    </Modal>
  )
}
