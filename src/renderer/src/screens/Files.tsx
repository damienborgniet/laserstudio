import { useCallback, useEffect, useMemo, useState } from 'react'
import { Copy, Download, FilePlus2, FolderOpen, MoreVertical, Pencil, Search, Star, Trash2, Upload } from 'lucide-react'
import type { ProjectSummary } from '@shared/projects'
import { useStore } from '@/store'
import { newProject, openProject, pcall, pdo } from '@/lib/projects'
import { guardUnsaved } from '@/lib/projectUi'
import { Badge, Btn, cx, IconBtn, Modal } from '@/components/ui'
import { ProjectThumb } from '@/components/ProjectThumb'

const fmtDate = (iso: string): string => new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })
const cutLine = (p: ProjectSummary): string =>
  p.cutting && p.cutting.power > 0 && p.cutting.speed > 0
    ? `Découpe ${p.cutting.power} % · ${p.cutting.speed} mm/min · ${p.cutting.passes} passe${p.cutting.passes > 1 ? 's' : ''}${p.cutting.airAssist ? ' · air assist' : ''}`
    : 'Réglages de découpe non définis'

export function Files(): JSX.Element {
  const [items, setItems] = useState<ProjectSummary[] | null>(null)
  const [q, setQ] = useState('')
  const [menu, setMenu] = useState<number | null>(null)
  const [renaming, setRenaming] = useState<ProjectSummary | null>(null)
  const [deleting, setDeleting] = useState<ProjectSummary | null>(null)
  const current = useStore((s) => s.project)
  const notify = useStore((s) => s.notify)

  const reload = useCallback(async () => setItems((await pcall('list')) ?? []), [])
  useEffect(() => void reload(), [reload])

  const shown = useMemo(() => (items ?? []).filter((p) => !q.trim() || `${p.name} ${p.materialName ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())), [items, q])
  const isOpen = (p: ProjectSummary): boolean => current.id === p.id
  const blockedIfOpen = (p: ProjectSummary, what: string): boolean => {
    if (!isOpen(p)) return false
    notify('info', `Ce projet est ouvert : ${what} depuis l'écran Préparer.`)
    return true
  }

  return (
    <div className="flex h-full flex-col gap-3 p-3">
      <div className="flex items-center gap-2">
        <h1 className="mr-2 text-[15px] font-semibold">Fichiers</h1>
        <label className="flex h-9 w-72 items-center gap-2 rounded-lg border border-line bg-panel px-3 focus-within:border-accent">
          <Search size={15} className="text-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher un projet…" className="w-full bg-transparent text-[13px] outline-none" />
        </label>
        <div className="flex-1" />
        <Btn icon={<Upload size={15} />} onClick={async () => { const r = await pcall('importProject'); if (r?.imported) { notify('success', `« ${r.name} » importé.`); void reload() } }}>Importer</Btn>
        <Btn variant="primary" icon={<FilePlus2 size={15} />} onClick={() => guardUnsaved(() => { newProject(); useStore.getState().setScreen('prepare') })}>Nouveau projet</Btn>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {items === null ? null : shown.length === 0 ? (
          <div className="grid h-full place-items-center">
            <div className="max-w-sm rounded-xl border border-dashed border-line bg-panel/60 p-8 text-center">
              <FolderOpen className="mx-auto mb-3 text-muted" size={26} />
              <p className="text-[13px] text-muted">{items.length ? 'Aucun projet ne correspond à la recherche.' : "Aucun projet enregistré. Préparez une découpe puis appuyez sur Ctrl+S, ou importez un fichier .laserstudio."}</p>
            </div>
          </div>
        ) : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(290px,1fr))] gap-3">
            {shown.map((p) => (
              <li key={p.id} className={cx('relative flex flex-col rounded-xl border bg-panel shadow-panel transition-colors', isOpen(p) ? 'border-accent/70' : 'border-line hover:border-muted/50')}>
                <button className="block text-left" onClick={() => guardUnsaved(() => void openProject(p.id))} title="Ouvrir">
                  <ProjectThumb svg={p.thumbnail} className="m-3 mb-2 h-36" />
                </button>
                <div className="flex items-start gap-1 px-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[14px] font-semibold" title={p.name}>{p.name}</span>
                      {isOpen(p) && <Badge tone="accent">Ouvert</Badge>}
                    </div>
                    <div className="text-[11.5px] text-muted">
                      {p.elementCount} élément{p.elementCount > 1 ? 's' : ''} · plaque {p.sheet.width} × {p.sheet.height} mm
                    </div>
                  </div>
                  <IconBtn className="size-7" active={p.favorite} onClick={async () => { await pcall('toggleFavorite', p.id); void reload() }} title="Favori" aria-label="Favori"><Star size={15} fill={p.favorite ? 'currentColor' : 'none'} /></IconBtn>
                  <IconBtn className="size-7" onClick={() => setMenu(menu === p.id ? null : p.id)} aria-label="Actions"><MoreVertical size={15} /></IconBtn>
                </div>
                <div className="space-y-0.5 px-3 pb-3 pt-2 text-[12px] text-muted">
                  <div>{p.materialName ? `${p.materialName} · ${p.thicknessMm} mm${p.profileName ? ` · ${p.profileName}` : ''}` : 'Matériau non choisi'}</div>
                  <div>{cutLine(p)}</div>
                  <div className="pt-1 text-[11px]">Modifié {fmtDate(p.modifiedAt)} · créé {fmtDate(p.createdAt)}</div>
                </div>
                {menu === p.id && (
                  <>
                    <div className="fixed inset-0 z-30" onClick={() => setMenu(null)} />
                    <div className="fade-in absolute right-2 top-[200px] z-40 w-44 rounded-lg border border-line bg-panel2 p-1 shadow-panel">
                      <MenuItem icon={<FolderOpen size={14} />} onClick={() => (setMenu(null), guardUnsaved(() => void openProject(p.id)))}>Ouvrir</MenuItem>
                      <MenuItem icon={<Copy size={14} />} onClick={async () => { setMenu(null); await pcall('duplicate', p.id); void reload() }}>Dupliquer</MenuItem>
                      <MenuItem icon={<Pencil size={14} />} onClick={() => { setMenu(null); if (!blockedIfOpen(p, 'renommez-le')) setRenaming(p) }}>Renommer</MenuItem>
                      <MenuItem icon={<Download size={14} />} onClick={async () => { setMenu(null); const r = await pcall('exportProject', p.id); if (r?.saved) notify('success', 'Projet exporté.') }}>Exporter…</MenuItem>
                      <MenuItem danger icon={<Trash2 size={14} />} onClick={() => { setMenu(null); if (!blockedIfOpen(p, 'fermez-le (Nouveau projet) avant de le supprimer')) setDeleting(p) }}>Supprimer</MenuItem>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {renaming && <RenameDialog p={renaming} onClose={() => setRenaming(null)} onDone={() => { setRenaming(null); void reload() }} />}
      {deleting && (
        <Modal title="Supprimer ce projet ?" onClose={() => setDeleting(null)}>
          <p className="text-[13px] text-muted">« <span className="text-ink">{deleting.name}</span> » sera supprimé de cet ordinateur. Pour le conserver, exportez-le d'abord.</p>
          <div className="mt-4 flex justify-end gap-2">
            <Btn onClick={() => setDeleting(null)}>Annuler</Btn>
            <Btn variant="danger" onClick={async () => { const p = deleting; setDeleting(null); await pcall('remove', p.id); void reload() }}>Supprimer</Btn>
          </div>
        </Modal>
      )}
    </div>
  )
}

function MenuItem({ icon, children, onClick, danger }: { icon: JSX.Element; children: string; onClick: () => void; danger?: boolean }): JSX.Element {
  return <button className={cx('flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[13px] hover:bg-panel', danger && 'text-danger')} onClick={onClick}>{icon}{children}</button>
}

function RenameDialog({ p, onClose, onDone }: { p: ProjectSummary; onClose: () => void; onDone: () => void }): JSX.Element {
  const [name, setName] = useState(p.name)
  const submit = async (): Promise<void> => {
    if (name.trim() && (await pdo('rename', p.id, name))) onDone()
  }
  return (
    <Modal title="Renommer le projet" onClose={onClose}>
      <input autoFocus maxLength={120} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void submit()} className="h-9 w-full rounded-lg border border-line bg-bg/60 px-3 text-[13px] outline-none focus:border-accent" />
      <div className="mt-4 flex justify-end gap-2">
        <Btn onClick={onClose}>Annuler</Btn>
        <Btn variant="primary" disabled={!name.trim()} onClick={() => void submit()}>Renommer</Btn>
      </div>
    </Modal>
  )
}
