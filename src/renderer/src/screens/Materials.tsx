import { useCallback, useEffect, useMemo, useState } from 'react'
import { Box, Check, ChevronRight, Copy, Cpu, DatabaseBackup, Download, Flame, Globe, Heart, Layers, Pencil, Plus, Scissors, Search, Star, Trash2, Upload, Wind, X } from 'lucide-react'
import { Badge, Btn, cx, IconBtn, Modal, Notice, NumField, Panel, Toggle } from '@/components/ui'
import { call } from '@/lib/materialsApi'
import { useStore } from '@/store'
import {
  CATEGORIES, ENGRAVE_MODE_LABEL, FORBIDDEN_RE, SOURCE_LABEL, emptyProfile, isCuttingSet, isEngravingSet,
  type Category, type EngraveMode, type Material, type Profile, type ProfileInput, type Source
} from '@shared/materials'

const ALL = 'Tous les matériaux'
const QUICK_THICKNESSES = [1, 2, 3, 4, 5, 6, 8, 10, 12]
const toInput = (p: Profile): ProfileInput => ({ name: p.name, source: p.source, notes: p.notes, engraving: p.engraving, cutting: p.cutting })

export function Materials(): JSX.Element {
  const notify = useStore((s) => s.notify)
  const [materials, setMaterials] = useState<Material[]>([])
  const [loading, setLoading] = useState(true)
  const [cat, setCat] = useState<Category | typeof ALL>(ALL)
  const [onlyFav, setOnlyFav] = useState(false)
  const [q, setQ] = useState('')
  const [selId, setSelId] = useState<number | null>(null)
  const [dialog, setDialog] = useState<null | { kind: 'material'; edit?: Material } | { kind: 'delete'; m: Material }>(null)

  const reload = useCallback(async () => {
    const list = await call('list')
    if (list) setMaterials(list)
    setLoading(false)
  }, [])
  useEffect(() => { void reload() }, [reload])

  const list = useMemo(
    () => materials.filter((m) => (cat === ALL || m.category === cat) && (!onlyFav || m.favorite) && m.name.toLowerCase().includes(q.trim().toLowerCase())),
    [materials, cat, onlyFav, q]
  )
  const mat = materials.find((m) => m.id === selId) ?? list[0] ?? null
  const count = (c: Category | typeof ALL): number => (c === ALL ? materials.length : materials.filter((m) => m.category === c).length)

  const run = async (fn: () => Promise<unknown>, ok?: string): Promise<boolean> => {
    const r = await fn()
    if (r === undefined) return false
    await reload()
    if (ok) notify('success', ok)
    return true
  }

  const doImport = async (): Promise<void> => {
    const r = await call('importProfiles')
    if (!r?.imported) return
    await reload()
    notify(r.errors.length ? 'warn' : 'success', `${r.profiles} profil(s) et ${r.materials} nouveau(x) matériau(x) importés.${r.errors.length ? ` Ignorés : ${r.errors.join(' ; ')}` : ''}`)
  }
  const doExport = async (): Promise<void> => {
    const r = await call('exportProfiles')
    if (r?.saved) notify('success', `${r.count} profil(s) exporté(s).`)
    else if (r && !r.saved) notify('info', 'Export annulé.')
  }
  const doBackup = async (): Promise<void> => {
    const r = await call('backup')
    if (r) notify('success', `Base sauvegardée : ${r.path}`)
  }

  return (
    <div className="flex h-full flex-col gap-3 p-3">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-[16px] font-semibold">Bibliothèque de matériaux</h1>
          <p className="text-[12.5px] text-muted">Vos réglages pour la Falcon 2 (22 W) — aucun réglage n'est fourni d'office</p>
        </div>
        <Btn variant="primary" icon={<Plus size={16} />} onClick={() => setDialog({ kind: 'material' })}>Nouveau matériau</Btn>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-[240px_260px_minmax(0,1fr)] gap-3">
        <Panel className="flex flex-col p-3">
          <div className="relative mb-3">
            <Search size={15} className="absolute left-2.5 top-2.5 text-muted" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher un matériau…" className="h-9 w-full rounded-lg border border-line bg-bg/60 pl-8 pr-2 outline-none transition-colors placeholder:text-muted focus:border-accent" />
          </div>
          <nav className="space-y-0.5">
            {[ALL, ...CATEGORIES].map((c) => (
              <button key={c} onClick={() => { setCat(c as Category | typeof ALL); setOnlyFav(false) }} className={cx('flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 transition-colors', cat === c && !onlyFav ? 'bg-accent/15 text-accent' : 'hover:bg-panel2')}>
                <Layers size={16} className={cat === c && !onlyFav ? '' : 'text-muted'} />
                <span className="flex-1 text-left">{c}</span>
                <span className="text-[12px] text-muted">{count(c as Category | typeof ALL)}</span>
              </button>
            ))}
            <button onClick={() => setOnlyFav(!onlyFav)} className={cx('flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 transition-colors', onlyFav ? 'bg-accent/15 text-accent' : 'hover:bg-panel2')}>
              <Star size={16} className={onlyFav ? '' : 'text-muted'} />
              <span className="flex-1 text-left">Favoris</span>
              <span className="text-[12px] text-muted">{materials.filter((m) => m.favorite).length}</span>
            </button>
          </nav>
          <div className="mt-auto space-y-2 pt-3">
            <button onClick={() => notify('info', 'La bibliothèque en ligne (réglages communautaires) est prévue plus tard.')} className="flex w-full items-center gap-2.5 rounded-lg border border-line bg-panel2 p-2.5 text-left transition-colors hover:border-accent/60">
              <Globe size={17} className="text-accent" />
              <span><span className="block font-medium">Bibliothèque en ligne</span><span className="text-[11.5px] text-muted">À venir</span></span>
            </button>
            <div className="grid grid-cols-2 gap-2">
              <Btn icon={<Upload size={14} />} onClick={() => void doImport()}>Importer</Btn>
              <Btn icon={<Download size={14} />} onClick={() => void doExport()}>Exporter</Btn>
            </div>
            <Btn className="w-full" icon={<DatabaseBackup size={14} />} onClick={() => void doBackup()}>Sauvegarder la base</Btn>
          </div>
        </Panel>

        <Panel className="min-h-0 overflow-y-auto p-2">
          {loading && <p className="p-4 text-center text-muted">Chargement…</p>}
          {!loading && list.length === 0 && <p className="p-4 text-center text-muted">{materials.length ? 'Aucun matériau.' : "Base indisponible (lancez l'application Electron)."}</p>}
          {list.map((m) => (
            <button key={m.id} onClick={() => setSelId(m.id)} className={cx('mb-1 flex w-full items-center gap-3 rounded-lg border p-2.5 text-left transition-colors', mat?.id === m.id ? 'border-accent/70 bg-accent/10' : 'border-transparent hover:bg-panel2')}>
              <Swatch cat={m.category} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{m.name}</span>
                <span className="text-[11.5px] text-muted">{m.thicknesses.length ? m.thicknesses.map((t) => t.mm).join(' · ') + ' mm' : 'Aucune épaisseur'}</span>
              </span>
              {m.favorite ? <Heart size={14} className="fill-accent text-accent" /> : <ChevronRight size={15} className="text-muted" />}
            </button>
          ))}
        </Panel>

        {mat ? (
          <Detail key={mat.id} mat={mat} run={run} reload={reload} onEdit={() => setDialog({ kind: 'material', edit: mat })} onDelete={() => setDialog({ kind: 'delete', m: mat })} />
        ) : (
          <Panel className="grid place-items-center text-muted">Sélectionnez un matériau.</Panel>
        )}
      </div>

      {dialog?.kind === 'material' && (
        <MaterialDialog edit={dialog.edit} onClose={() => setDialog(null)} onSave={async (v) => {
          const ok = await run(() => (dialog.edit ? call('updateMaterial', dialog.edit.id, v) : call('createMaterial', v)).then((r) => r ?? (dialog.edit ? undefined : undefined)), dialog.edit ? 'Matériau modifié.' : 'Matériau ajouté.')
          if (ok) setDialog(null)
        }} />
      )}
      {dialog?.kind === 'delete' && (
        <Modal title="Supprimer ce matériau ?" onClose={() => setDialog(null)}>
          <p className="text-[13px]">« {dialog.m.name} » et tous ses profils seront supprimés. Cette action est définitive.</p>
          <div className="mt-4 flex justify-end gap-2">
            <Btn onClick={() => setDialog(null)}>Annuler</Btn>
            <Btn variant="danger" icon={<Trash2 size={15} />} onClick={async () => { if (await run(() => call('deleteMaterial', dialog.m.id), 'Matériau supprimé.')) { setSelId(null); setDialog(null) } }}>Supprimer</Btn>
          </div>
        </Modal>
      )}
    </div>
  )
}

type Run = (fn: () => Promise<unknown>, ok?: string) => Promise<boolean>

function Detail({ mat, run, reload, onEdit, onDelete }: { mat: Material; run: Run; reload: () => Promise<void>; onEdit: () => void; onDelete: () => void }): JSX.Element {
  const notify = useStore((s) => s.notify)
  const setActive = useStore((s) => s.setActiveProfile)
  const setScreen = useStore((s) => s.setScreen)
  const [thId, setThId] = useState<number | null>(mat.thicknesses[0]?.id ?? null)
  const [pfId, setPfId] = useState<number | null>(null)
  const [adding, setAdding] = useState(false)
  const [mm, setMm] = useState('')

  const th = mat.thicknesses.find((t) => t.id === thId) ?? mat.thicknesses[0] ?? null
  const profile = th?.profiles.find((p) => p.id === pfId) ?? th?.profiles[0] ?? null

  const addThickness = async (v: number): Promise<void> => {
    const id = await call('addThickness', mat.id, v)
    if (id === undefined) return
    await reload()
    setThId(id)
    setPfId(null)
    setAdding(false)
    setMm('')
  }
  const addProfile = async (): Promise<void> => {
    if (!th) return
    const id = await call('createProfile', th.id, { ...emptyProfile(), name: `Profil ${th.profiles.length + 1}` })
    if (id === undefined) return
    await reload()
    setPfId(id)
  }

  return (
    <Panel className="flex min-h-0 flex-col overflow-y-auto p-4">
      <div className="flex items-center gap-3">
        <Swatch cat={mat.category} big />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[17px] font-semibold">{mat.name}</h2>
          <p className="truncate text-[12px] text-muted">{mat.category}{mat.manufacturer ? ` · ${mat.manufacturer}` : ''}</p>
        </div>
        <IconBtn onClick={() => void run(() => call('toggleMaterialFavorite', mat.id))} title="Favori" aria-label="Favori"><Star size={18} className={mat.favorite ? 'fill-warn text-warn' : ''} /></IconBtn>
        <IconBtn onClick={onEdit} title="Modifier" aria-label="Modifier"><Pencil size={16} /></IconBtn>
        <IconBtn onClick={() => void run(() => call('duplicateMaterial', mat.id), 'Matériau dupliqué.')} title="Dupliquer" aria-label="Dupliquer"><Copy size={16} /></IconBtn>
        <IconBtn onClick={onDelete} title="Supprimer" aria-label="Supprimer" className="hover:!text-danger"><Trash2 size={16} /></IconBtn>
      </div>
      {mat.notes && <p className="mt-2 rounded-lg bg-bg/50 px-3 py-2 text-[12px] text-muted">{mat.notes}</p>}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="mr-1 text-muted">Épaisseur</span>
        {mat.thicknesses.map((t) => (
          <button key={t.id} onClick={() => { setThId(t.id); setPfId(null) }} className={cx('h-8 min-w-12 whitespace-nowrap rounded-lg border px-2.5 text-[12.5px] transition-all', th?.id === t.id ? 'border-accent bg-accent/15 text-accent' : 'border-line bg-panel2 hover:border-muted')}>{t.mm} mm</button>
        ))}
        {adding ? (
          <span className="flex items-center gap-1.5">
            {QUICK_THICKNESSES.filter((v) => !mat.thicknesses.some((t) => t.mm === v)).map((v) => (
              <button key={v} onClick={() => void addThickness(v)} className="h-8 rounded-lg border border-dashed border-line px-2 text-[12px] text-muted hover:border-accent hover:text-accent">{v}</button>
            ))}
            <input autoFocus value={mm} onChange={(e) => setMm(e.target.value)} placeholder="autre (mm)" onKeyDown={(e) => { if (e.key === 'Enter') void addThickness(parseFloat(mm.replace(',', '.'))); if (e.key === 'Escape') setAdding(false) }} className="h-8 w-24 rounded-lg border border-accent bg-bg/60 px-2 outline-none" />
            <IconBtn onClick={() => setAdding(false)} aria-label="Annuler"><X size={15} /></IconBtn>
          </span>
        ) : (
          <button onClick={() => setAdding(true)} className="flex h-8 items-center gap-1 rounded-lg border border-dashed border-line px-2.5 text-[12.5px] text-muted hover:border-accent hover:text-accent"><Plus size={14} /> Épaisseur</button>
        )}
        {th && <IconBtn onClick={() => void run(() => call('deleteThickness', th.id), 'Épaisseur supprimée.')} title="Supprimer cette épaisseur et ses profils" aria-label="Supprimer l'épaisseur" className="hover:!text-danger"><Trash2 size={14} /></IconBtn>}
      </div>

      {!th && <div className="mt-6 rounded-xl border border-dashed border-line p-6 text-center text-muted">Ajoutez une épaisseur pour créer des profils de réglages.</div>}

      {th && (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="mr-1 text-muted">Profil</span>
            {th.profiles.map((p) => (
              <button key={p.id} onClick={() => setPfId(p.id)} className={cx('flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-[12.5px] transition-all', profile?.id === p.id ? 'border-accent bg-accent/15 text-accent' : 'border-line bg-panel2 hover:border-muted')}>
                {p.favorite && <Star size={12} className="fill-warn text-warn" />}{p.name}
              </button>
            ))}
            <button onClick={() => void addProfile()} className="flex h-8 items-center gap-1 rounded-lg border border-dashed border-line px-2.5 text-[12.5px] text-muted hover:border-accent hover:text-accent"><Plus size={14} /> Profil</button>
          </div>
          {profile ? (
            <ProfileEditor key={profile.id} profile={profile} run={run} onDeleted={() => setPfId(null)} onUse={() => {
              if (!isCuttingSet(profile.cutting) && !isEngravingSet(profile.engraving)) return notify('warn', "Renseignez d'abord au moins une opération (puissance et vitesse > 0).")
              setActive({ materialName: mat.name, thicknessMm: th.mm, profile })
              notify('success', `Profil « ${mat.name} · ${th.mm} mm · ${profile.name} » sélectionné pour la découpe.`)
              setScreen('prepare')
            }} />
          ) : (
            <div className="mt-4 rounded-xl border border-dashed border-line p-6 text-center text-muted">Aucun profil pour {th.mm} mm. Créez-en un et saisissez vos réglages.</div>
          )}
        </>
      )}
    </Panel>
  )
}

function ProfileEditor({ profile, run, onDeleted, onUse }: { profile: Profile; run: Run; onDeleted: () => void; onUse: () => void }): JSX.Element {
  const [d, setD] = useState<ProfileInput>(toInput(profile))
  const dirty = JSON.stringify(d) !== JSON.stringify(toInput(profile))
  const eng = (p: Partial<ProfileInput['engraving']>): void => setD({ ...d, engraving: { ...d.engraving, ...p } })
  const cut = (p: Partial<ProfileInput['cutting']>): void => setD({ ...d, cutting: { ...d.cutting, ...p } })
  const unset = !isCuttingSet(d.cutting) && !isEngravingSet(d.engraving)

  return (
    <div className="mt-3 flex flex-1 flex-col">
      <div className="grid grid-cols-[1fr_190px] gap-2">
        <input value={d.name} maxLength={80} onChange={(e) => setD({ ...d, name: e.target.value })} aria-label="Nom du profil" className="h-9 rounded-lg border border-line bg-bg/60 px-3 outline-none focus:border-accent" />
        <select value={d.source} onChange={(e) => setD({ ...d, source: e.target.value as Source })} aria-label="Source" className="h-9 rounded-lg border border-line bg-bg/60 px-2 outline-none focus:border-accent">
          {(Object.keys(SOURCE_LABEL) as Source[]).map((s) => <option key={s} value={s}>{SOURCE_LABEL[s]}</option>)}
        </select>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3">
        <div className="rounded-xl border border-line bg-panel2/60 p-3.5">
          <h3 className="mb-2 flex items-center gap-2 font-semibold"><Flame size={16} className="text-warn" />Gravure {!isEngravingSet(d.engraving) && <Badge tone="muted">à renseigner</Badge>}</h3>
          <div className="space-y-2">
            <NumField label="Puissance" unit="%" value={d.engraving.power} min={0} max={100} onCommit={(v) => eng({ power: v })} />
            <NumField label="Vitesse" unit="mm/min" digits={0} step={100} value={d.engraving.speed} min={0} max={60000} onCommit={(v) => eng({ speed: v })} />
            <NumField label="Passes" digits={0} value={d.engraving.passes} min={1} max={100} onCommit={(v) => eng({ passes: Math.round(v) })} />
            <NumField label="Intervalle" unit="mm" digits={2} step={0.01} value={d.engraving.lineInterval} min={0.01} max={5} onCommit={(v) => eng({ lineInterval: v })} />
            <label className="flex items-center gap-2"><span className="w-14 shrink-0 text-muted">Mode</span>
              <select value={d.engraving.mode} onChange={(e) => eng({ mode: e.target.value as EngraveMode })} className="h-8 flex-1 rounded-lg border border-line bg-bg/60 px-2 outline-none focus:border-accent">
                {(Object.keys(ENGRAVE_MODE_LABEL) as EngraveMode[]).map((m) => <option key={m} value={m}>{ENGRAVE_MODE_LABEL[m]}</option>)}
              </select>
            </label>
          </div>
        </div>
        <div className="rounded-xl border border-line bg-panel2/60 p-3.5">
          <h3 className="mb-2 flex items-center gap-2 font-semibold"><Scissors size={16} className="text-accent" />Découpe {!isCuttingSet(d.cutting) && <Badge tone="muted">à renseigner</Badge>}</h3>
          <div className="space-y-2">
            <NumField label="Puissance" unit="%" value={d.cutting.power} min={0} max={100} onCommit={(v) => cut({ power: v })} />
            <NumField label="Vitesse" unit="mm/min" digits={0} step={100} value={d.cutting.speed} min={0} max={60000} onCommit={(v) => cut({ speed: v })} />
            <NumField label="Passes" digits={0} value={d.cutting.passes} min={1} max={100} onCommit={(v) => cut({ passes: Math.round(v) })} />
            <div className="flex items-center justify-between pt-1"><span className="flex items-center gap-1.5 text-muted"><Wind size={14} /> Air Assist</span><Toggle checked={d.cutting.airAssist} onChange={(v) => cut({ airAssist: v })} /></div>
          </div>
        </div>
      </div>

      <textarea value={d.notes} maxLength={1000} onChange={(e) => setD({ ...d, notes: e.target.value })} placeholder="Notes (origine du réglage, résultat de l'essai…)" rows={2} className="mt-3 w-full resize-none rounded-lg border border-line bg-bg/60 px-3 py-2 outline-none placeholder:text-muted focus:border-accent" />
      <div className="mt-3"><Notice>{d.source === 'personal' ? 'Réglages indicatifs : validez-les toujours sur une chute avant la pièce finale.' : `${SOURCE_LABEL[d.source]} : indicatif, à tester sur une chute avant utilisation.`}</Notice></div>

      <div className="mt-auto flex flex-wrap gap-2 pt-4">
        <Btn disabled={!dirty} variant={dirty ? 'primary' : 'secondary'} icon={<Check size={15} />} onClick={() => void run(() => call('updateProfile', profile.id, d), 'Profil enregistré.')}>Enregistrer</Btn>
        <IconBtn onClick={() => void run(() => call('toggleProfileFavorite', profile.id))} title="Profil favori" aria-label="Profil favori"><Star size={17} className={profile.favorite ? 'fill-warn text-warn' : ''} /></IconBtn>
        <Btn icon={<Copy size={15} />} onClick={() => void run(() => call('duplicateProfile', profile.id), 'Profil dupliqué.')}>Dupliquer</Btn>
        <Btn icon={<Trash2 size={15} />} onClick={async () => { if (await run(() => call('deleteProfile', profile.id), 'Profil supprimé.')) onDeleted() }}>Supprimer</Btn>
        <Btn variant="primary" className="ml-auto" disabled={dirty || unset} title={dirty ? "Enregistrez d'abord vos modifications" : unset ? 'Renseignez puissance et vitesse' : undefined} icon={<Check size={16} />} onClick={onUse}>Utiliser ce profil</Btn>
      </div>
    </div>
  )
}

function MaterialDialog({ edit, onClose, onSave }: { edit?: Material; onClose: () => void; onSave: (v: { name: string; category: Category; manufacturer: string; notes: string }) => Promise<void> }): JSX.Element {
  const [v, setV] = useState({ name: edit?.name ?? '', category: edit?.category ?? ('Bois' as Category), manufacturer: edit?.manufacturer ?? '', notes: edit?.notes ?? '' })
  const [busy, setBusy] = useState(false)
  const forbidden = FORBIDDEN_RE.test(v.name) || FORBIDDEN_RE.test(v.manufacturer)
  const input = 'h-9 w-full rounded-lg border border-line bg-bg/60 px-3 outline-none focus:border-accent'
  return (
    <Modal title={edit ? 'Modifier le matériau' : 'Nouveau matériau'} onClose={onClose}>
      <div className="space-y-3">
        <label className="block"><span className="mb-1 block text-muted">Nom</span><input autoFocus value={v.name} maxLength={80} onChange={(e) => setV({ ...v, name: e.target.value })} className={input} /></label>
        <label className="block"><span className="mb-1 block text-muted">Catégorie</span>
          <select value={v.category} onChange={(e) => setV({ ...v, category: e.target.value as Category })} className={input}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
        </label>
        <label className="block"><span className="mb-1 block text-muted">Fabricant (facultatif)</span><input value={v.manufacturer} maxLength={80} onChange={(e) => setV({ ...v, manufacturer: e.target.value })} className={input} /></label>
        <label className="block"><span className="mb-1 block text-muted">Notes</span><textarea value={v.notes} maxLength={1000} rows={3} onChange={(e) => setV({ ...v, notes: e.target.value })} className={cx(input, 'h-auto resize-none py-2')} /></label>
        {forbidden && <Notice tone="danger">Matériau chloré (PVC, vinyle, simili-cuir…) : dangereux à découper au laser, il sera refusé.</Notice>}
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Btn onClick={onClose}>Annuler</Btn>
        <Btn variant="primary" loading={busy} disabled={!v.name.trim() || forbidden} onClick={async () => { setBusy(true); await onSave(v); setBusy(false) }}>{edit ? 'Enregistrer' : 'Ajouter'}</Btn>
      </div>
    </Modal>
  )
}

function Swatch({ cat, big }: { cat: Category; big?: boolean }): JSX.Element {
  const bg = cat === 'Bois' ? 'from-[#d7b184] to-[#a9794c]' : cat === 'Plastiques' ? 'from-[#8fd5e6] to-[#4a8fa5]' : 'from-[#c9bfae] to-[#8c826f]'
  return <span className={cx('grid shrink-0 place-items-center rounded-lg bg-gradient-to-br text-black/40', bg, big ? 'size-12' : 'size-10')}>{cat === 'Plastiques' ? <Cpu size={big ? 20 : 17} /> : <Box size={big ? 20 : 17} />}</span>
}
