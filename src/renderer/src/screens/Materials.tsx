import { useMemo, useState } from 'react'
import { Box, ChevronRight, Copy, Cpu, Flame, Globe, Heart, Layers, MoreHorizontal, Pencil, Scissors, Search, Star, Wind, Upload, Check } from 'lucide-react'
import { Badge, Btn, cx, Notice, Panel, Toggle } from '@/components/ui'
import { useStore } from '@/store'

/**
 * DONNÉES FICTIVES — maquette de la phase 1.
 * Ces valeurs ne sont PAS des réglages validés : elles servent uniquement à montrer l'interface.
 * La vraie bibliothèque (SQLite) arrive en phase 3.
 */
type Cat = 'Bois' | 'Plastiques' | 'Autres'
interface MockMaterial { id: string; name: string; cat: Cat; thicknesses: number[]; fav?: boolean }
const MOCK: MockMaterial[] = [
  { id: 'ply-birch', name: 'Contreplaqué bouleau', cat: 'Bois', thicknesses: [2, 3, 4, 5, 6, 8, 10], fav: true },
  { id: 'mdf', name: 'MDF', cat: 'Bois', thicknesses: [2, 3, 4, 6, 8, 12] },
  { id: 'linden', name: 'Bois de tilleul', cat: 'Bois', thicknesses: [1, 2, 3, 4, 6] },
  { id: 'ply-poplar', name: 'Contreplaqué peuplier', cat: 'Bois', thicknesses: [3, 4, 5, 6, 8, 10] },
  { id: 'pine', name: 'Bois massif (pin)', cat: 'Bois', thicknesses: [3, 5, 8, 10, 20] },
  { id: 'pmma-clear', name: 'PMMA transparent', cat: 'Plastiques', thicknesses: [2, 3, 5] },
  { id: 'pmma-black', name: 'PMMA noir', cat: 'Plastiques', thicknesses: [2, 3, 5] },
  { id: 'cardboard', name: 'Carton', cat: 'Autres', thicknesses: [1, 2, 3] },
  { id: 'leather', name: 'Cuir', cat: 'Autres', thicknesses: [1, 2, 3] }
]
const CATS: Array<'Tous les matériaux' | Cat> = ['Tous les matériaux', 'Bois', 'Plastiques', 'Autres']

// Valeurs d'exemple dérivées de l'épaisseur, uniquement pour l'affichage de la maquette.
const mockSettings = (t: number): { eng: { p: number; v: number; passes: number; gap: number }; cut: { p: number; v: number; passes: number; air: boolean } } => ({
  eng: { p: 20, v: 3000, passes: 1, gap: 0.1 },
  cut: { p: 100, v: Math.max(150, 700 - t * 100), passes: t > 6 ? 2 : 1, air: true }
})

export function Materials(): JSX.Element {
  const notify = useStore((s) => s.notify)
  const [cat, setCat] = useState<(typeof CATS)[number]>('Tous les matériaux')
  const [q, setQ] = useState('')
  const [sel, setSel] = useState('ply-birch')
  const [thick, setThick] = useState(3)
  const [favs, setFavs] = useState(() => new Set(MOCK.filter((m) => m.fav).map((m) => m.id)))
  const [onlyFav, setOnlyFav] = useState(false)

  const list = useMemo(() => MOCK.filter((m) => (cat === 'Tous les matériaux' || m.cat === cat) && (!onlyFav || favs.has(m.id)) && m.name.toLowerCase().includes(q.toLowerCase())), [cat, q, onlyFav, favs])
  const mat = MOCK.find((m) => m.id === sel) ?? MOCK[0]
  const t = mat.thicknesses.includes(thick) ? thick : mat.thicknesses[0]
  const s = mockSettings(t)
  const count = (c: (typeof CATS)[number]): number => (c === 'Tous les matériaux' ? MOCK.length : MOCK.filter((m) => m.cat === c).length)
  const soon = (what: string): void => notify('info', `${what} : disponible en phase 3 (base SQLite).`)

  return (
    <div className="flex h-full flex-col gap-3 p-3">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-[16px] font-semibold">Bibliothèque de matériaux</h1>
          <p className="text-[12.5px] text-muted">Réglages pour votre Falcon 2 (22 W)</p>
        </div>
        <Badge>DONNÉES FICTIVES — maquette, valeurs non utilisables</Badge>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-[250px_270px_minmax(0,1fr)] gap-3">
        <Panel className="flex flex-col p-3">
          <div className="relative mb-3">
            <Search size={15} className="absolute left-2.5 top-2.5 text-muted" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher un matériau…" className="h-9 w-full rounded-lg border border-line bg-bg/60 pl-8 pr-2 outline-none transition-colors placeholder:text-muted focus:border-accent" />
          </div>
          <nav className="space-y-0.5">
            {CATS.map((c) => (
              <button key={c} onClick={() => (setCat(c), setOnlyFav(false))} className={cx('flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 transition-colors', cat === c && !onlyFav ? 'bg-accent/15 text-accent' : 'text-ink hover:bg-panel2')}>
                <Layers size={16} className={cat === c && !onlyFav ? '' : 'text-muted'} />
                <span className="flex-1 text-left">{c}</span>
                <span className="text-[12px] text-muted">{count(c)}</span>
              </button>
            ))}
            <button onClick={() => setOnlyFav(!onlyFav)} className={cx('flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 transition-colors', onlyFav ? 'bg-accent/15 text-accent' : 'hover:bg-panel2')}>
              <Star size={16} className={onlyFav ? '' : 'text-muted'} />
              <span className="flex-1 text-left">Favoris</span>
              <span className="text-[12px] text-muted">{favs.size}</span>
            </button>
          </nav>
          <div className="mt-auto space-y-2 pt-3">
            <button onClick={() => soon('Bibliothèque en ligne')} className="flex w-full items-center gap-2.5 rounded-lg border border-line bg-panel2 p-2.5 text-left transition-colors hover:border-accent/60">
              <Globe size={17} className="text-accent" />
              <span><span className="block font-medium">Bibliothèque en ligne</span><span className="text-[11.5px] text-muted">Réglages de la communauté (indicatifs)</span></span>
            </button>
            <Btn className="w-full" icon={<Upload size={15} />} onClick={() => soon('Import / export de profils')}>Importer / Exporter</Btn>
          </div>
        </Panel>

        <Panel className="min-h-0 overflow-y-auto p-2">
          {list.length === 0 && <p className="p-4 text-center text-muted">Aucun matériau.</p>}
          {list.map((m) => (
            <button key={m.id} onClick={() => setSel(m.id)} className={cx('mb-1 flex w-full items-center gap-3 rounded-lg border p-2.5 text-left transition-colors', sel === m.id ? 'border-accent/70 bg-accent/10' : 'border-transparent hover:bg-panel2')}>
              <Swatch cat={m.cat} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{m.name}</span>
                <span className="text-[11.5px] text-muted">{m.thicknesses[0]} – {m.thicknesses[m.thicknesses.length - 1]} mm</span>
              </span>
              {favs.has(m.id) ? <Heart size={14} className="text-accent" /> : <ChevronRight size={15} className="text-muted" />}
            </button>
          ))}
        </Panel>

        <Panel className="flex min-h-0 flex-col overflow-y-auto p-4">
          <div className="flex items-center gap-3">
            <Swatch cat={mat.cat} big />
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-[17px] font-semibold">{mat.name}</h2>
              <p className="text-[12px] text-muted">{mat.cat} · profil « Standard » (exemple)</p>
            </div>
            <button onClick={() => setFavs((f) => { const n = new Set(f); n.has(mat.id) ? n.delete(mat.id) : n.add(mat.id); return n })} className="grid size-9 place-items-center rounded-lg text-muted transition-colors hover:bg-panel2 hover:text-warn" title="Favori" aria-label="Favori">
              <Star size={18} className={favs.has(mat.id) ? 'fill-warn text-warn' : ''} />
            </button>
            <button className="grid size-9 place-items-center rounded-lg text-muted hover:bg-panel2" aria-label="Plus" onClick={() => soon('Menu du matériau')}><MoreHorizontal size={18} /></button>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="mr-1 text-muted">Épaisseur</span>
            {mat.thicknesses.map((n) => (
              <button key={n} onClick={() => setThick(n)} className={cx('h-8 min-w-12 whitespace-nowrap rounded-lg border px-2.5 text-[12.5px] transition-all', t === n ? 'border-accent bg-accent/15 text-accent' : 'border-line bg-panel2 hover:border-muted')}>{n} mm</button>
            ))}
            <button onClick={() => soon('Ajout d\'une épaisseur')} className="grid size-8 place-items-center rounded-lg border border-dashed border-line text-muted hover:border-accent hover:text-accent" aria-label="Ajouter une épaisseur">+</button>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <SettingsCard title="Gravure" icon={<Flame size={16} className="text-warn" />} rows={[['Puissance', `${s.eng.p} %`], ['Vitesse', `${s.eng.v} mm/min`], ['Passes', String(s.eng.passes)], ['Intervalle de lignes', `${s.eng.gap.toFixed(2)} mm`]]} />
            <SettingsCard title="Découpe" icon={<Scissors size={16} className="text-accent" />} rows={[['Puissance', `${s.cut.p} %`], ['Vitesse', `${s.cut.v} mm/min`], ['Passes', String(s.cut.passes)]]} extra={<div className="flex items-center justify-between py-2"><span className="flex items-center gap-1.5 text-muted"><Wind size={14} /> Air Assist</span><Toggle checked={s.cut.air} onChange={() => soon('Réglage Air Assist')} /></div>} />
          </div>

          <div className="mt-4"><Notice>Valeurs fictives de maquette. Les réglages réels seront ajoutés par vous ou importés, et toujours à tester sur une chute.</Notice></div>

          <div className="mt-auto flex gap-2 pt-4">
            <Btn icon={<Copy size={15} />} onClick={() => soon('Duplication')}>Dupliquer</Btn>
            <Btn icon={<Pencil size={15} />} onClick={() => soon('Modification')}>Modifier</Btn>
            <Btn variant="primary" className="ml-auto flex-1" icon={<Check size={16} />} onClick={() => soon('Appliquer ce matériau')}>Utiliser ce matériau</Btn>
          </div>
        </Panel>
      </div>
    </div>
  )
}

function Swatch({ cat, big }: { cat: Cat; big?: boolean }): JSX.Element {
  const bg = cat === 'Bois' ? 'from-[#d7b184] to-[#a9794c]' : cat === 'Plastiques' ? 'from-[#8fd5e6] to-[#4a8fa5]' : 'from-[#c9bfae] to-[#8c826f]'
  return <span className={cx('grid shrink-0 place-items-center rounded-lg bg-gradient-to-br text-black/40', bg, big ? 'size-12' : 'size-10')}>{cat === 'Plastiques' ? <Cpu size={big ? 20 : 17} /> : <Box size={big ? 20 : 17} />}</span>
}

function SettingsCard({ title, icon, rows, extra }: { title: string; icon: JSX.Element; rows: Array<[string, string]>; extra?: JSX.Element }): JSX.Element {
  return (
    <div className="rounded-xl border border-line bg-panel2/60 p-3.5">
      <h3 className="mb-1 flex items-center gap-2 font-semibold">{icon}{title}</h3>
      <dl className="divide-y divide-line/60">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-center justify-between py-2"><dt className="text-muted">{k}</dt><dd className="tabular-nums">{v}</dd></div>
        ))}
        {extra}
      </dl>
    </div>
  )
}
