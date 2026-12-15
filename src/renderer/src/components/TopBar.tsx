import { useState } from 'react'
import { Box, Crosshair, FolderOpen, Library, Scissors, Settings, Zap, Layers } from 'lucide-react'
import { useStore, type Screen } from '@/store'
import { Btn, cx, Modal, NumField, Notice } from './ui'

const TABS: Array<{ id: Screen; label: string; icon: JSX.Element }> = [
  { id: 'prepare', label: 'Préparer', icon: <Crosshair size={16} /> },
  { id: 'materials', label: 'Matériaux', icon: <Box size={16} /> },
  { id: 'cut', label: 'Découpe', icon: <Scissors size={16} /> },
  { id: 'files', label: 'Fichiers', icon: <FolderOpen size={16} /> },
  { id: 'library', label: 'Bibliothèque', icon: <Library size={16} /> }
]

export function TopBar(): JSX.Element {
  const screen = useStore((s) => s.screen)
  const setScreen = useStore((s) => s.setScreen)
  const [settings, setSettings] = useState(false)
  return (
    <header className="flex h-14 shrink-0 items-center justify-between border-b border-line bg-bg px-4">
      <div className="flex items-center gap-2.5">
        <span className="grid size-8 place-items-center rounded-lg bg-accent/15 text-accent ring-1 ring-accent/40">
          <Zap size={18} />
        </span>
        <span className="text-[15px] font-semibold tracking-tight">Atelier Laser</span>
        <span className="rounded-md bg-panel2 px-1.5 py-0.5 text-[11px] text-muted">v{__APP_VERSION__}</span>
      </div>

      <nav className="flex items-center gap-1 rounded-xl border border-line bg-panel p-1" aria-label="Navigation principale">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setScreen(t.id)}
            aria-current={screen === t.id ? 'page' : undefined}
            className={cx(
              'flex h-8 items-center gap-2 rounded-lg px-3.5 text-[13px] font-medium transition-all duration-150',
              screen === t.id ? 'bg-accent text-[#06201d] shadow-glow' : 'text-muted hover:bg-panel2 hover:text-ink'
            )}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </nav>

      <div className="flex items-center gap-3">
        {/* État réel : aucun port série n'est ouvert avant la phase 6. */}
        <div className="flex items-center gap-2 rounded-lg border border-line bg-panel px-3 py-1.5" title="La communication USB sera disponible en phase 6.">
          <span className="size-2 rounded-full bg-muted" />
          <div className="leading-tight">
            <div className="text-[12px] font-medium">Falcon 2 (22W)</div>
            <div className="text-[11px] text-muted">Non connecté</div>
          </div>
        </div>
        <button onClick={() => setSettings(true)} className="grid size-9 place-items-center rounded-lg text-muted transition-colors hover:bg-panel2 hover:text-ink" aria-label="Paramètres" title="Paramètres">
          <Settings size={18} />
        </button>
      </div>
      {settings && <SettingsDialog onClose={() => setSettings(false)} />}
    </header>
  )
}

function SettingsDialog({ onClose }: { onClose: () => void }): JSX.Element {
  const machine = useStore((s) => s.machine)
  const setMachine = useStore((s) => s.setMachine)
  return (
    <Modal title="Paramètres" onClose={onClose}>
      <div className="mb-3 flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wide text-muted">
        <Layers size={14} /> Zone machine
      </div>
      <div className="space-y-2">
        <NumField label="Largeur" unit="mm" value={machine.width} min={50} max={2000} onCommit={(v) => setMachine({ ...machine, width: v })} />
        <NumField label="Hauteur" unit="mm" value={machine.height} min={50} max={2000} onCommit={(v) => setMachine({ ...machine, height: v })} />
      </div>
      <p className="mt-3 text-[12px] text-muted">Référence Falcon 2 22W : 400 × 415 mm.</p>
      <div className="mt-3">
        <Notice>Une zone plus grande que la course réelle de la machine fausse les contrôles de limites.</Notice>
      </div>
      <div className="mt-4 flex justify-end">
        <Btn variant="primary" onClick={onClose}>
          Fermer
        </Btn>
      </div>
    </Modal>
  )
}
