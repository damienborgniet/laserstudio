import { useEffect, useState } from 'react'
import { AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalSpaceBetween, AlignStartHorizontal, AlignStartVertical, AlignVerticalSpaceBetween, Copy, Eye, EyeOff, LayoutGrid, Link2, Link2Off, MoreVertical, Plus, Trash2, Box, RotateCw, Save, FilePlus2, Shapes, Undo2, Scissors, PenLine, ImagePlus, SlidersHorizontal, PackagePlus } from 'lucide-react'
import { elementBox, sheetArea, usageEstimate, useStore, type AlignMode, type LaserElement } from '@/store'
import { Btn, cx, IconBtn, NumField, Panel } from '@/components/ui'
import { LaserControl } from '@/components/LaserControl'
import { newProject, pcall, saveProject } from '@/lib/projects'
import { cancelNesting, runNesting, STRATEGIES, undoNesting } from '@/lib/nesting/run'
import { guardUnsaved, useProjectUi } from '@/lib/projectUi'
import { Workspace } from '@/components/Workspace'
import { importFromDialog } from '@/lib/importFiles'
import { pickImageFile, useImageWizard } from '@/lib/image/wizard'
import { useBoxWizard } from '@/lib/boxes/wizard'
import { round, unionBox } from '@/lib/geometry'
import { withRotation, withSize } from '@/lib/transform'

export function Prepare(): JSX.Element {
  useShortcuts()
  return (
    <div className="grid h-full grid-cols-[280px_minmax(0,1fr)_290px] gap-3 p-3">
      <div className="flex min-h-0 flex-col gap-3">
        <ProjectPanel />
        <ElementList />
        <SheetPanel />
      </div>
      <Workspace />
      <div className="flex min-h-0 flex-col gap-3 overflow-y-auto">
        <Inspector />
        <AlignPanel />
        <NestingPanel />
        <LaserControl />
      </div>
    </div>
  )
}

function useShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.target instanceof HTMLInputElement) return
      const s = useStore.getState()
      const mod = e.ctrlKey || e.metaKey
      const k = e.key.toLowerCase()
      if (mod && k === 'z') (e.preventDefault(), e.shiftKey ? s.redo() : s.undo())
      else if (mod && k === 'y') (e.preventDefault(), s.redo())
      else if (mod && k === 'd') (e.preventDefault(), s.duplicate(s.selectedIds))
      else if (mod && k === 'a') (e.preventDefault(), s.select(s.elements.filter((x) => x.visible).map((x) => x.id)))
      else if (mod && k === 'o') (e.preventDefault(), void importFromDialog())
      else if (k === 'delete' || k === 'backspace') s.remove(s.selectedIds)
      else if (k === 'escape') s.select([])
      else if (!mod && k === 'v') s.setTool('select')
      else if (!mod && k === 'h') s.setTool('hand')
      else if (k.startsWith('arrow') && s.selectedIds.length) {
        e.preventDefault()
        const d = e.shiftKey ? 10 : 1
        const dx = k === 'arrowleft' ? -d : k === 'arrowright' ? d : 0
        const dy = k === 'arrowup' ? -d : k === 'arrowdown' ? d : 0
        moveSelection(dx, dy)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

/** Déplace la sélection de (dx, dy) mm, sans jamais sortir de la zone utilisable. */
function moveSelection(dx: number, dy: number): void {
  const s = useStore.getState()
  const sel = s.elements.filter((e) => s.selectedIds.includes(e.id) && e.visible)
  const box = unionBox(sel.map(elementBox))
  if (!box) return
  const area = sheetArea(s.sheet)
  const nx = Math.min(Math.max(box.x + dx, area.x), area.x + area.w - box.w)
  const ny = Math.min(Math.max(box.y + dy, area.y), area.y + area.h - box.h)
  const rx = nx - box.x
  const ry = ny - box.y
  if (Math.abs(rx) < 1e-9 && Math.abs(ry) < 1e-9) return
  s.checkpoint()
  s.patchMany(Object.fromEntries(sel.map((e) => [e.id, { x: round(e.x + rx, 2), y: round(e.y + ry, 2) }])))
}

// ---------------- Projet ----------------
function ProjectPanel(): JSX.Element {
  const project = useStore((s) => s.project)
  const setProject = useStore((s) => s.setProject)
  const openSaveAs = useProjectUi((s) => s.openSaveAs)
  return (
    <Panel
      title="Projet"
      actions={<span className={cx('text-[11.5px]', project.dirty ? 'text-warn' : 'text-muted')}>{project.dirty ? '● Non enregistré' : project.id === null ? 'Jamais enregistré' : 'Enregistré'}</span>}
    >
      <div className="space-y-2 px-3.5 pb-3">
        <input
          value={project.name}
          maxLength={120}
          onChange={(e) => setProject({ name: e.target.value })}
          onBlur={() => !project.name.trim() && setProject({ name: 'Sans titre' })}
          aria-label="Nom du projet"
          className="h-8 w-full rounded-lg border border-line bg-bg/60 px-2.5 text-[13px] outline-none focus:border-accent"
        />
        <div className="flex gap-1.5">
          <Btn variant={project.dirty || project.id === null ? 'primary' : 'secondary'} className="flex-1" icon={<Save size={15} />} onClick={() => void saveProject()} title="Enregistrer (Ctrl+S)">Enregistrer</Btn>
          <Btn onClick={() => openSaveAs(true)} title="Enregistrer sous (Ctrl+Maj+S)">Sous…</Btn>
          <IconBtn className="size-9 border border-line" onClick={() => guardUnsaved(newProject)} title="Nouveau projet" aria-label="Nouveau projet"><FilePlus2 size={16} /></IconBtn>
        </div>
      </div>
    </Panel>
  )
}

// ---------------- Éléments ----------------
function ElementList(): JSX.Element {
  const elements = useStore((s) => s.elements)
  const selectedIds = useStore((s) => s.selectedIds)
  const [menu, setMenu] = useState<string | null>(null)
  const st = useStore.getState
  return (
    <Panel
      className="flex min-h-0 flex-1 flex-col"
      title={`Éléments (${elements.length})`}
      actions={<div className="flex gap-0.5"><IconBtn onClick={() => useBoxWizard.getState().show()} title="Créer une boîte" aria-label="Créer une boîte"><PackagePlus size={17} /></IconBtn><IconBtn onClick={pickImageFile} title="Graver une photo" aria-label="Importer une photo"><ImagePlus size={17} /></IconBtn><IconBtn onClick={() => void importFromDialog()} title="Importer des SVG (Ctrl+O)" aria-label="Importer des SVG"><Plus size={17} /></IconBtn></div>}
    >
      <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2 pb-2">
        {elements.length === 0 && <li className="px-2 py-6 text-center text-[12.5px] text-muted">Aucun élément. Importez des SVG, une photo, ou créez une boîte.</li>}
        {elements.map((el) => (
          <li key={el.id} className="relative">
            <div
              onClick={(e) => el.visible && st().select([el.id], e.shiftKey || e.ctrlKey)}
              className={cx('group flex cursor-pointer items-center gap-2.5 rounded-lg border px-2 py-1.5 transition-colors', selectedIds.includes(el.id) ? 'border-accent/70 bg-accent/10' : 'border-transparent hover:bg-panel2', !el.visible && 'opacity-50')}
            >
              <Thumb el={el} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium" title={el.name}>{el.name}</div>
                <div className="text-[11.5px] tabular-nums text-muted">{round(el.w, 1)} × {round(el.h, 1)} mm · <span className={el.operation === 'engrave' ? 'text-warn' : ''}>{el.operation === 'engrave' ? 'Graver' : 'Découper'}</span></div>
              </div>
              <IconBtn className="size-7" onClick={(e) => (e.stopPropagation(), st().toggleVisible(el.id))} title={el.visible ? 'Masquer' : 'Afficher'} aria-label={el.visible ? 'Masquer' : 'Afficher'}>
                {el.visible ? <Eye size={15} /> : <EyeOff size={15} />}
              </IconBtn>
              <IconBtn className="size-7" onClick={(e) => (e.stopPropagation(), setMenu(menu === el.id ? null : el.id))} aria-label="Actions"><MoreVertical size={15} /></IconBtn>
            </div>
            {menu === el.id && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setMenu(null)} />
                <div className="fade-in absolute right-1 top-9 z-40 w-56 rounded-lg border border-line bg-panel2 p-1 shadow-panel">
                  <button className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-panel" onClick={() => (st().duplicate([el.id]), setMenu(null))}><Copy size={14} /> Dupliquer</button>
                  {el.image ? <button className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-panel" onClick={() => { setMenu(null); useImageWizard.getState().openEdit(el) }}><SlidersHorizontal size={14} /> Réglages de la photo…</button> : <button className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-panel" onClick={async () => { setMenu(null); const ok = await pcall('saveTemplate', { name: el.name.replace(/\.svg$/i, ''), markup: el.markup, viewBox: el.viewBox, widthMm: el.w, heightMm: el.h }); if (ok !== undefined) st().notify('success', 'Modèle enregistré dans la Bibliothèque.') }}><Shapes size={14} /> Enregistrer comme modèle</button>}
                  <button className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-danger hover:bg-panel" onClick={() => (st().remove([el.id]), setMenu(null))}><Trash2 size={14} /> Supprimer</button>
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
    </Panel>
  )
}

function Thumb({ el }: { el: LaserElement }): JSX.Element {
  return (
    <span className="grid size-9 shrink-0 place-items-center rounded-md border border-line bg-bg/70 p-1">
      <svg className="thumb size-full" viewBox={`${el.viewBox.x} ${el.viewBox.y} ${el.viewBox.w} ${el.viewBox.h}`} preserveAspectRatio="xMidYMid meet" overflow="visible" dangerouslySetInnerHTML={{ __html: el.markup }} />
    </span>
  )
}

// ---------------- Matériau (plaque) ----------------
function SheetPanel(): JSX.Element {
  const sheet = useStore((s) => s.sheet)
  const machine = useStore((s) => s.machine)
  const elements = useStore((s) => s.elements)
  const setSheet = useStore((s) => s.setSheet)
  const pct = usageEstimate(elements, sheet)
  const active = useStore((s) => s.activeProfile)
  return (
    <Panel title="Matériau" icon={<Box size={15} className="text-muted" />}>
      <div className="grid grid-cols-2 gap-x-3 gap-y-2 px-3.5 pb-3">
        <Field label="Largeur"><NumField unit="mm" value={sheet.width} min={10} max={machine.width * 2} onCommit={(v) => setSheet({ width: v })} /></Field>
        <Field label="Hauteur"><NumField unit="mm" value={sheet.height} min={10} max={machine.height * 2} onCommit={(v) => setSheet({ height: v })} /></Field>
        <Field label="Marge (bord)"><NumField unit="mm" value={sheet.margin} min={0} max={Math.min(sheet.width, sheet.height) / 2 - 1} onCommit={(v) => setSheet({ margin: v })} /></Field>
        <Field label="Espacement"><NumField unit="mm" value={sheet.spacing} min={0} max={50} onCommit={(v) => setSheet({ spacing: v })} /></Field>
      </div>
      <div className="border-t border-line px-3.5 py-2 text-[12px]">
        <span className="text-muted">Profil : </span>
        {active ? <span className="font-medium">{active.materialName} · {active.thicknessMm} mm · {active.profile.name}</span> : <span className="text-muted">aucun (voir Matériaux)</span>}
      </div>
      <div className="border-t border-line px-3.5 py-2.5" title="Estimation d'après les boîtes englobantes des pièces visibles, pas la surface réelle des tracés.">
        <div className="mb-1.5 flex items-center justify-between text-[12px]">
          <span className="text-muted">Utilisation (estimée)</span>
          <span className="font-semibold tabular-nums">{Math.round(pct)} %</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-bg"><div className="h-full rounded-full bg-accent transition-all duration-300" style={{ width: `${pct}%` }} /></div>
      </div>
    </Panel>
  )
}
const Field = ({ label, children }: { label: string; children: React.ReactNode }): JSX.Element => (
  <div><div className="mb-1 text-[11.5px] text-muted">{label}</div>{children}</div>
)

// ---------------- Inspecteur ----------------
function Inspector(): JSX.Element {
  const elements = useStore((s) => s.elements)
  const selectedIds = useStore((s) => s.selectedIds)
  const sheet = useStore((s) => s.sheet)
  const [lock, setLock] = useState(true)
  const sel = elements.filter((e) => selectedIds.includes(e.id) && e.visible)
  const single = sel.length === 1 ? sel[0] : null
  const box = unionBox(sel.map(elementBox))
  const area = sheetArea(sheet)
  const s = useStore.getState

  const moveTo = (nx: number | null, ny: number | null): void => {
    if (!box) return
    const dx = nx === null ? 0 : nx - box.x
    const dy = ny === null ? 0 : ny - box.y
    const fx = Math.min(Math.max(box.x + dx, area.x), area.x + area.w - box.w) - box.x
    const fy = Math.min(Math.max(box.y + dy, area.y), area.y + area.h - box.h) - box.y
    if (Math.abs(fx - dx) > 1e-6 || Math.abs(fy - dy) > 1e-6) s().notify('warn', 'Valeur limitée : la pièce doit rester dans la zone utilisable.')
    s().checkpoint()
    s().patchMany(Object.fromEntries(sel.map((e) => [e.id, { x: round(e.x + fx, 2), y: round(e.y + fy, 2) }])))
  }
  const resize = (w: number, h: number): void => {
    if (!single) return
    const next = withSize(single, w, h, area)
    if (!next) return s().notify('warn', 'Cette taille dépasse la zone utilisable de la plaque.')
    s().checkpoint()
    s().patch(single.id, { x: round(next.x, 2), y: round(next.y, 2), w: round(next.w, 2), h: round(next.h, 2) })
  }
  const rotate = (deg: number): void => {
    if (!single) return
    const next = withRotation(single, deg, area)
    if (!next) return s().notify('warn', 'Cette rotation fait dépasser la pièce de la plaque.')
    s().checkpoint()
    s().patch(single.id, { rotation: round(next.rotation, 1), x: round(next.x, 2), y: round(next.y, 2) })
  }
  const ratio = single ? single.w / single.h : 1

  return (
    <Panel title={sel.length > 1 ? `${sel.length} éléments sélectionnés` : 'Élément sélectionné'}>
      <div className={cx('space-y-2 px-3.5 pb-3.5', !box && 'pointer-events-none opacity-45')}>
        {!box && <p className="pb-1 text-[12.5px] text-muted">Sélectionnez un élément dans la liste ou sur la plaque.</p>}
        <div className="grid grid-cols-2 gap-2">
          <NumField label="X" unit="mm" digits={2} value={box?.x ?? 0} onCommit={(v) => moveTo(v, null)} />
          <NumField label="Y" unit="mm" digits={2} value={box?.y ?? 0} onCommit={(v) => moveTo(null, v)} />
        </div>
        <div className="flex items-end gap-1.5">
          <div className="grid flex-1 grid-cols-1 gap-2">
            <NumField label="Largeur" unit="mm" digits={2} disabled={!single} value={single?.w ?? box?.w ?? 0} min={0.5} onCommit={(v) => resize(v, lock ? v / ratio : single!.h)} />
            <NumField label="Hauteur" unit="mm" digits={2} disabled={!single} value={single?.h ?? box?.h ?? 0} min={0.5} onCommit={(v) => resize(lock ? v * ratio : single!.w, v)} />
          </div>
          <IconBtn disabled={!single} active={lock} onClick={() => setLock(!lock)} title={lock ? 'Proportions verrouillées' : 'Proportions libres (déforme le dessin)'} aria-label="Verrouiller les proportions">
            {lock ? <Link2 size={16} /> : <Link2Off size={16} />}
          </IconBtn>
        </div>
        <div className="flex items-center gap-1.5">
          <NumField label="Rotation" unit="°" digits={1} disabled={!single} value={single?.rotation ?? 0} onCommit={rotate} className="flex-1" />
          <IconBtn disabled={!single} onClick={() => rotate((single?.rotation ?? 0) + 90)} title="Pivoter de 90°" aria-label="Pivoter de 90°"><RotateCw size={16} /></IconBtn>
        </div>
        {single?.image && (
          <Btn className="w-full" icon={<SlidersHorizontal size={14} />} onClick={() => useImageWizard.getState().openEdit(single)}>Réglages de la photo…</Btn>
        )}
        {!single?.image && <div>
          <div className="mb-1 text-[11.5px] text-muted">Opération</div>
          <div className="grid grid-cols-2 gap-1 rounded-lg border border-line bg-bg/40 p-0.5">
            {([['cut', 'Découper', Scissors], ['engrave', 'Graver', PenLine]] as const).map(([op, label, Icon]) => {
              const on = sel.length > 0 && sel.every((e) => e.operation === op)
              return (
                <button key={op} onClick={() => { s().checkpoint(); s().patchMany(Object.fromEntries(sel.map((e) => [e.id, { operation: op }]))) }}
                  className={cx('flex items-center justify-center gap-1.5 rounded-md py-1.5 text-[12.5px] transition-colors', on ? (op === 'cut' ? 'bg-accent/15 text-accent' : 'bg-warn/15 text-warn') : 'text-muted hover:text-ink')}>
                  <Icon size={14} /> {label}
                </button>
              )
            })}
          </div>
        </div>}
        {sel.length > 1 && <p className="text-[11.5px] text-muted">X/Y déplacent le groupe. Taille et rotation : un seul élément à la fois.</p>}
      </div>
    </Panel>
  )
}

// ---------------- Alignement ----------------
function AlignPanel(): JSX.Element {
  const n = useStore((s) => s.selectedIds.length)
  const align = useStore((s) => s.align)
  const items: Array<[AlignMode, JSX.Element, string]> = [
    ['left', <AlignStartVertical size={16} />, 'Aligner à gauche'],
    ['centerH', <AlignCenterVertical size={16} />, 'Centrer horizontalement'],
    ['right', <AlignEndVertical size={16} />, 'Aligner à droite'],
    ['distH', <AlignHorizontalSpaceBetween size={16} />, 'Répartir horizontalement (3+)'],
    ['top', <AlignStartHorizontal size={16} />, 'Aligner en haut'],
    ['centerV', <AlignCenterHorizontal size={16} />, 'Centrer verticalement'],
    ['bottom', <AlignEndHorizontal size={16} />, 'Aligner en bas'],
    ['distV', <AlignVerticalSpaceBetween size={16} />, 'Répartir verticalement (3+)']
  ]
  return (
    <Panel title="Aligner">
      <div className="grid grid-cols-4 gap-1 px-3 pb-3">
        {items.map(([m, icon, tip]) => (
          <IconBtn key={m} disabled={!n} onClick={() => align(m)} title={tip + (n === 1 ? ' (sur la plaque)' : '')} aria-label={tip} className="h-9 w-full border border-line/60">{icon}</IconBtn>
        ))}
      </div>
    </Panel>
  )
}

const fmtMm2 = (v: number): string => `${Math.round(v).toLocaleString('fr-FR')} mm²`

function NestingPanel(): JSX.Element {
  const nesting = useStore((s) => s.nesting)
  const setNesting = useStore((s) => s.setNesting)
  const count = useStore((s) => s.elements.filter((e) => e.visible).length)
  const r = nesting.result
  const pct = r ? (r.usedArea / r.usableArea) * 100 : 0
  return (
    <div className="mt-auto space-y-2">
      {r && (
        <Panel title="Résultat de l'imbrication" actions={<button onClick={undoNesting} className="flex items-center gap-1 text-[12px] text-muted hover:text-ink" title="Revenir à la disposition précédente"><Undo2 size={13} /> Annuler</button>}>
          <dl className="space-y-1.5 px-3.5 pb-3 text-[12.5px]">
            <Stat label="Pièces disposées" value={`${r.placed} / ${r.total}`} warn={r.placed < r.total} />
            <Stat label="Surface des pièces" value={`${fmtMm2(r.usedArea)} · ${pct.toFixed(1).replace('.', ',')} %`} />
            <Stat label="Surface restante" value={fmtMm2(Math.max(0, r.usableArea - r.usedArea))} />
            {r.strategy === 'time' && <Stat label="Déplacements à vide" value={`≈ ${Math.round(r.travel)} mm (estimation)`} />}
          </dl>
          {r.unplaced.length > 0 && (
            <div className="mx-3.5 mb-3 rounded-lg border border-danger/50 bg-danger/10 px-2.5 py-2 text-[12px] text-[#f2a0a0]">
              Impossible à placer : {r.unplaced.join(', ')}. Rangées à droite de la plaque.
            </div>
          )}
          {r.approximated.length > 0 && <p className="mx-3.5 mb-3 text-[11.5px] text-warn">Contour illisible, rectangle utilisé : {r.approximated.join(', ')}.</p>}
          <p className="border-t border-line px-3.5 py-2 text-[11px] leading-snug text-muted">
            Surface calculée d'après les contours (trous comptés pleins). Précision de la grille : {String(r.cell).replace('.', ',')} mm ; espacement respecté. Calculé en {(r.ms / 1000).toFixed(1).replace('.', ',')} s.
          </p>
        </Panel>
      )}
      <div className="space-y-1" role="radiogroup" aria-label="Stratégie d'imbrication">
        {STRATEGIES.map((st) => (
          <button
            key={st.id}
            role="radio"
            aria-checked={nesting.strategy === st.id}
            disabled={nesting.running}
            title={st.hint}
            onClick={() => setNesting({ strategy: st.id })}
            className={cx('flex w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-[12.5px] transition-colors disabled:opacity-50', nesting.strategy === st.id ? 'border-accent/70 bg-accent/10 text-ink' : 'border-line text-muted hover:text-ink')}
          >
            <span className={cx('size-3 rounded-full border', nesting.strategy === st.id ? 'border-accent bg-accent' : 'border-muted')} />
            {st.label}
          </button>
        ))}
      </div>
      <Btn variant="primary" className="h-11 w-full text-[13.5px] tracking-wide" icon={<LayoutGrid size={17} />} loading={nesting.running} disabled={count === 0} onClick={() => void runNesting(nesting.strategy)}>
        IMBRICATION AUTOMATIQUE
      </Btn>
      {nesting.running ? (
        <div className="flex items-center justify-between text-[11.5px] text-muted">
          <span className="truncate">{nesting.progress}</span>
          <button className="ml-2 shrink-0 text-ink underline" onClick={cancelNesting}>Arrêter</button>
        </div>
      ) : (
        <p className="text-center text-[11px] text-muted">{count === 0 ? 'Importez des SVG pour commencer.' : 'Annulable : Ctrl+Z ou « Annuler » dans le résultat.'}</p>
      )}
    </div>
  )
}

const Stat = ({ label, value, warn }: { label: string; value: string; warn?: boolean }): JSX.Element => (
  <div className="flex items-baseline justify-between gap-3">
    <dt className="text-muted">{label}</dt>
    <dd className={cx('text-right font-medium tabular-nums', warn && 'text-warn')}>{value}</dd>
  </div>
)
