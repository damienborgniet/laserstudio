import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Box, FolderOpen, Library as LibraryIcon, Plus, Shapes, Star, Trash2 } from 'lucide-react'
import type { ProjectSummary, SvgTemplate } from '@shared/projects'
import type { Material } from '@shared/materials'
import { SOURCE_LABEL, isCuttingSet } from '@shared/materials'
import { useStore } from '@/store'
import { call } from '@/lib/materialsApi'
import { openProject, pcall, pdo } from '@/lib/projects'
import { guardUnsaved } from '@/lib/projectUi'
import { sanitizeMarkup } from '@/lib/svg'
import { Badge, Btn, IconBtn, Modal, Panel } from '@/components/ui'
import { ProjectThumb } from '@/components/ProjectThumb'

/** Bibliothèque personnelle : favoris (matériaux, réglages, projets) et modèles SVG réutilisables. */
export function Library(): JSX.Element {
  const [materials, setMaterials] = useState<Material[]>([])
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const [templates, setTemplates] = useState<SvgTemplate[]>([])
  const [deleting, setDeleting] = useState<SvgTemplate | null>(null)
  const { setScreen, setActiveProfile, notify, addSvgs } = useStore.getState()

  const reload = useCallback(async () => {
    setMaterials((await call('list')) ?? [])
    setProjects(((await pcall('list')) ?? []).filter((p) => p.favorite))
    setTemplates((await pcall('listTemplates')) ?? [])
  }, [])
  useEffect(() => void reload(), [reload])

  const favMaterials = materials.filter((m) => m.favorite)
  const favProfiles = materials.flatMap((m) => m.thicknesses.flatMap((t) => t.profiles.filter((p) => p.favorite).map((p) => ({ m, t, p }))))

  return (
    <div className="grid h-full grid-cols-2 gap-3 overflow-y-auto p-3 [grid-auto-rows:min-content]">
      <Panel title="Matériaux favoris" icon={<Box size={15} className="text-muted" />}>
        <List empty="Aucun matériau favori. Marquez-en depuis l'écran Matériaux (étoile).">
          {favMaterials.map((m) => (
            <Row key={m.id} title={m.name} sub={`${m.category} · ${m.thicknesses.length} épaisseur${m.thicknesses.length > 1 ? 's' : ''}`} action={<Btn onClick={() => setScreen('materials')}>Voir</Btn>} />
          ))}
        </List>
      </Panel>

      <Panel title="Réglages favoris" icon={<Star size={15} className="text-muted" />}>
        <List empty="Aucun réglage favori. Marquez un profil d'une étoile dans l'écran Matériaux.">
          {favProfiles.map(({ m, t, p }) => (
            <Row
              key={p.id}
              title={`${m.name} · ${t.mm} mm · ${p.name}`}
              sub={<>{isCuttingSet(p.cutting) ? `Découpe ${p.cutting.power} % · ${p.cutting.speed} mm/min · ${p.cutting.passes} passe${p.cutting.passes > 1 ? 's' : ''}` : 'Découpe non renseignée'} <Badge tone="muted">{SOURCE_LABEL[p.source]}</Badge></>}
              action={<Btn variant="primary" disabled={!isCuttingSet(p.cutting)} onClick={() => { setActiveProfile({ materialName: m.name, thicknessMm: t.mm, profile: p }); notify('success', `Profil « ${p.name} » choisi.`); setScreen('prepare') }}>Utiliser</Btn>}
            />
          ))}
        </List>
      </Panel>

      <Panel title="Projets favoris" icon={<FolderOpen size={15} className="text-muted" />}>
        <List empty="Aucun projet favori. Marquez-en depuis l'écran Fichiers (étoile).">
          {projects.map((p) => (
            <li key={p.id} className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-panel2">
              <ProjectThumb svg={p.thumbnail} className="size-14 shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium">{p.name}</div>
                <div className="text-[11.5px] text-muted">{p.elementCount} élément{p.elementCount > 1 ? 's' : ''}{p.materialName ? ` · ${p.materialName} ${p.thicknessMm} mm` : ''}</div>
              </div>
              <Btn onClick={() => guardUnsaved(() => void openProject(p.id))}>Ouvrir</Btn>
            </li>
          ))}
        </List>
      </Panel>

      <Panel title="Modèles SVG" icon={<Shapes size={15} className="text-muted" />}>
        <List empty="Aucun modèle. Dans Préparer, menu ⋮ d'un élément → « Enregistrer comme modèle ».">
          {templates.map((t) => (
            <li key={t.id} className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-panel2">
              <span className="grid size-14 shrink-0 place-items-center rounded-lg border border-line bg-bg/70 p-1.5">
                <svg className="thumb size-full" viewBox={`${t.viewBox.x} ${t.viewBox.y} ${t.viewBox.w} ${t.viewBox.h}`} preserveAspectRatio="xMidYMid meet" overflow="visible" dangerouslySetInnerHTML={{ __html: safe(t.markup) }} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium" title={t.name}>{t.name}</div>
                <div className="text-[11.5px] tabular-nums text-muted">{t.widthMm.toFixed(1)} × {t.heightMm.toFixed(1)} mm</div>
              </div>
              <Btn icon={<Plus size={14} />} onClick={() => { addSvgs([{ name: t.name, markup: safe(t.markup), viewBox: t.viewBox, widthMm: t.widthMm, heightMm: t.heightMm }]); notify('success', `« ${t.name} » ajouté à la plaque.`); setScreen('prepare') }}>Ajouter</Btn>
              <IconBtn onClick={() => setDeleting(t)} title="Supprimer" aria-label="Supprimer"><Trash2 size={15} /></IconBtn>
            </li>
          ))}
        </List>
      </Panel>

      {deleting && (
        <Modal title="Supprimer ce modèle ?" onClose={() => setDeleting(null)}>
          <p className="text-[13px] text-muted">« <span className="text-ink">{deleting.name}</span> » sera retiré de la bibliothèque. Les projets qui l'utilisent ne sont pas touchés.</p>
          <div className="mt-4 flex justify-end gap-2">
            <Btn onClick={() => setDeleting(null)}>Annuler</Btn>
            <Btn variant="danger" onClick={async () => { const t = deleting; setDeleting(null); if (await pdo('deleteTemplate', t.id)) void reload() }}>Supprimer</Btn>
          </div>
        </Modal>
      )}
      <div className="col-span-2 flex items-center gap-2 px-1 text-[11.5px] text-muted"><LibraryIcon size={13} /> Ces éléments sont stockés sur cet ordinateur.</div>
    </div>
  )
}

/** Les modèles viennent de la base : nettoyés une seconde fois avant d'être injectés dans la page. */
function safe(markup: string): string {
  try { return sanitizeMarkup(markup) } catch { return '' }
}

function List({ children, empty }: { children: ReactNode; empty: string }): JSX.Element {
  const items = Array.isArray(children) ? children : children ? [children] : []
  return items.length ? <ul className="max-h-[360px] space-y-1 overflow-y-auto px-2 pb-3">{children}</ul> : <p className="px-3.5 pb-4 text-[12.5px] text-muted">{empty}</p>
}

function Row({ title, sub, action }: { title: string; sub: ReactNode; action: ReactNode }): JSX.Element {
  return (
    <li className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-panel2">
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-medium" title={title}>{title}</div>
        <div className="flex items-center gap-2 text-[11.5px] text-muted">{sub}</div>
      </div>
      {action}
    </li>
  )
}
