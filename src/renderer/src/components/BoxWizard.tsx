import { useEffect, useMemo, useState } from 'react'
import { PackagePlus, RotateCcw, X } from 'lucide-react'
import { buildBox, DEFAULT_BOX, LID_TYPES, type BoxParams } from '@shared/boxes'
import { useStore } from '@/store'
import { addBoxToSheet, fitReport, useBoxWizard } from '@/lib/boxes/wizard'
import { Btn, cx, IconBtn, Notice, NumField } from './ui'
import { FlatPreview, IsoPreview } from './BoxPreview'

const PRESETS: Array<{ label: string; hint: string; p: Partial<BoxParams> }> = [
  { label: 'Petite boîte', hint: '80 × 60 × 40 mm, couvercle posé', p: { dimMode: 'inside', width: 80, depth: 60, height: 40, lid: 'lip' } },
  { label: 'Rangement ouvert', hint: '200 × 150 × 80 mm, sans couvercle', p: { dimMode: 'inside', width: 200, depth: 150, height: 80, lid: 'none', fingerWidth: 12 } },
  { label: 'Coffret à charnière', hint: '120 × 80 × 60 mm, charnière souple', p: { dimMode: 'inside', width: 120, depth: 80, height: 60, lid: 'hinge' } },
  { label: 'Boîte fermée', hint: '100 × 100 × 50 mm, tout collé', p: { dimMode: 'inside', width: 100, depth: 100, height: 50, lid: 'closed' } }
]

function Range({ label, value, min, max, step = 1, unit, onChange }: { label: string; value: number; min: number; max: number; step?: number; unit: string; onChange: (v: number) => void }): JSX.Element {
  return (
    <label className="block">
      <div className="flex justify-between text-[12px]"><span className="text-muted">{label}</span><span className="tabular-nums">{Number(value.toFixed(2))} {unit}</span></div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-1 h-1.5 w-full cursor-pointer accent-[#12D6C5]" />
    </label>
  )
}

const Section = ({ title, children }: { title: string; children: React.ReactNode }): JSX.Element => (
  <section className="space-y-2.5">
    <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted">{title}</h3>
    {children}
  </section>
)

/** Assistant de création de boîtes à doigts : dimensions, matériau, fermeture et charnière, aperçu en direct, ajout à la plaque. */
export function BoxWizard(): JSX.Element | null {
  const { open, params, set, reset, close } = useBoxWizard()
  const sheet = useStore((s) => s.sheet)
  const profile = useStore((s) => s.activeProfile)
  const [tab, setTab] = useState<'flat' | 'iso'>('flat')
  const [autoNest, setAutoNest] = useState(true)
  const [busy, setBusy] = useState(false)
  const result = useMemo(() => buildBox(params), [params])
  const fit = useMemo(() => fitReport(result, sheet), [result, sheet])

  useEffect(() => {
    if (!open) return
    const h = (e: KeyboardEvent): void => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [open, close])

  if (!open) return null
  const blocked = result.errors.length > 0 || fit.tooBig.length > 0
  const matMm = profile?.thicknessMm
  const lid = LID_TYPES.find((l) => l.id === params.lid)!

  const add = async (): Promise<void> => {
    setBusy(true)
    try {
      if (await addBoxToSheet(result, autoNest)) close()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/60 backdrop-blur-[2px]" onMouseDown={close}>
      <div onMouseDown={(e) => e.stopPropagation()} className="fade-in flex h-[min(820px,95vh)] w-[min(1240px,96vw)] flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-panel">
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold"><PackagePlus size={17} className="text-accent" /> Créer une boîte</h2>
          <IconBtn onClick={close} aria-label="Fermer"><X size={16} /></IconBtn>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-[372px_1fr]">
          <div className="min-h-0 space-y-5 overflow-y-auto border-r border-line p-4">
            <Section title="Modèles de départ">
              <div className="grid grid-cols-2 gap-1.5">
                {PRESETS.map((p) => (
                  <button key={p.label} title={p.hint} onClick={() => set(p.p)} className="rounded-lg border border-line bg-bg/40 px-2.5 py-1.5 text-left text-[12.5px] transition-colors hover:border-accent/60">
                    <span className="block font-medium">{p.label}</span>
                    <span className="block text-[11px] text-muted">{p.hint}</span>
                  </button>
                ))}
              </div>
            </Section>

            <Section title="Dimensions">
              <div className="flex gap-1 rounded-lg border border-line bg-bg/40 p-1">
                {(['inside', 'outside'] as const).map((m) => (
                  <button key={m} onClick={() => set({ dimMode: m })} className={cx('h-7 flex-1 rounded-md text-[12.5px] font-medium transition-colors', params.dimMode === m ? 'bg-accent text-[#06201d]' : 'text-muted hover:text-ink')}>{m === 'inside' ? 'Intérieur (volume utile)' : 'Extérieur (encombrement)'}</button>
                ))}
              </div>
              <NumField label="Largeur" unit="mm" value={params.width} min={1} max={2000} onCommit={(v) => set({ width: v })} />
              <NumField label="Profond." unit="mm" value={params.depth} min={1} max={2000} onCommit={(v) => set({ depth: v })} />
              <NumField label="Hauteur" unit="mm" value={params.height} min={1} max={2000} onCommit={(v) => set({ height: v })} />
              <p className="text-[11.5px] text-muted">{params.dimMode === 'inside' ? 'Extérieur' : 'Intérieur'} : {(params.dimMode === 'inside' ? result.outside : result.inside).w.toFixed(1)} × {(params.dimMode === 'inside' ? result.outside : result.inside).d.toFixed(1)} × {(params.dimMode === 'inside' ? result.outside : result.inside).h.toFixed(1)} mm</p>
            </Section>

            <Section title="Matériau et laser">
              <NumField label="Épaisseur" unit="mm" value={params.thickness} min={0.5} max={20} step={0.1} digits={2} onCommit={(v) => set({ thickness: v })} />
              {matMm != null && Math.abs(matMm - params.thickness) > 0.01 && (
                <button onClick={() => set({ thickness: matMm })} className="text-[12px] text-accent hover:underline">Utiliser {matMm} mm (matériau choisi : {profile?.materialName})</button>
              )}
              <NumField label="Trait" unit="mm" value={params.kerf} min={0} max={1} step={0.01} digits={2} onCommit={(v) => set({ kerf: v })} />
              <p className="text-[11.5px] leading-snug text-muted">Trait de laser : matière retirée par la découpe. Mesure-le sur une chute : découpe un carré de 20 mm, mesure-le, et prends 20 − mesure. Les assemblages sont compensés avec cette valeur.</p>
            </Section>

            <Section title="Assemblage">
              <Range label="Largeur des doigts" unit="mm" value={params.fingerWidth} min={3} max={30} onChange={(v) => set({ fingerWidth: v })} />
            </Section>

            <Section title="Couvercle">
              <div className="space-y-1.5">
                {LID_TYPES.map((l) => (
                  <label key={l.id} className={cx('flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[12.5px] transition-colors', params.lid === l.id ? 'border-accent bg-accent/10' : 'border-line hover:border-muted/60')}>
                    <input type="radio" name="lid" checked={params.lid === l.id} onChange={() => set({ lid: l.id })} className="accent-[#12D6C5]" />
                    {l.label}
                  </label>
                ))}
              </div>
              <p className="text-[11.5px] leading-snug text-muted">{lid.hint}</p>
              {params.lid === 'lip' && <NumField label="Jeu" unit="mm" value={params.lipClearance} min={0} max={3} step={0.05} digits={2} onCommit={(v) => set({ lipClearance: v })} />}
              {params.lid === 'hinge' && (
                <div className="space-y-2 rounded-lg border border-line bg-bg/30 p-2.5">
                  <NumField label="Zone" unit="mm" value={params.hingeZone} min={5} max={80} onCommit={(v) => set({ hingeZone: v })} />
                  <NumField label="Fente" unit="mm" value={params.slitLength} min={4} max={80} onCommit={(v) => set({ slitLength: v })} />
                  <NumField label="Pont" unit="mm" value={params.slitGap} min={0.5} max={20} step={0.5} onCommit={(v) => set({ slitGap: v })} />
                  <NumField label="Pas" unit="mm" value={params.slitPitch} min={0.5} max={10} step={0.1} digits={2} onCommit={(v) => set({ slitPitch: v })} />
                  <p className="text-[11.5px] leading-snug text-muted">Zone : longueur de la bande qui se plie. Fente : longueur d'une fente. Pont : matière laissée entre deux fentes d'une rangée. Pas : distance entre deux rangées.</p>
                </div>
              )}
            </Section>
          </div>

          <div className="flex min-h-0 min-w-0 flex-col gap-3 p-4">
            <div className="flex items-center gap-2">
              <div className="flex gap-1 rounded-lg border border-line bg-bg/40 p-1">
                {([['flat', 'Pièces à plat'], ['iso', 'Boîte assemblée']] as const).map(([id, label]) => (
                  <button key={id} onClick={() => setTab(id)} className={cx('h-7 rounded-md px-3 text-[12.5px] font-medium transition-colors', tab === id ? 'bg-accent text-[#06201d]' : 'text-muted hover:text-ink')}>{label}</button>
                ))}
              </div>
              <p className="ml-auto text-[12px] text-muted">
                {result.panels.length ? <>{result.panels.length} pièces · {(fit.area / 100).toFixed(0)} cm² · {Math.round(fit.ratio * 100)} % de la zone utilisable ({sheet.width - 2 * sheet.margin} × {sheet.height - 2 * sheet.margin} mm)</> : 'Aucune pièce'}
              </p>
            </div>

            <div className="min-h-0 flex-1 rounded-lg border border-line bg-bg/50 p-3">
              {result.panels.length ? (tab === 'flat' ? <FlatPreview result={result} /> : <IsoPreview result={result} params={params} />) : (
                <div className="grid h-full place-items-center text-[13px] text-muted">Corrigez les réglages signalés ci-dessous pour voir la boîte.</div>
              )}
            </div>

            <div className="max-h-[132px] space-y-1.5 overflow-y-auto">
              {result.errors.map((e) => <Notice key={e} tone="danger">{e}</Notice>)}
              {fit.tooBig.length > 0 && <Notice tone="danger">Plaque trop petite : {fit.tooBig.join(', ')} ne tien{fit.tooBig.length > 1 ? 'nent' : 't'} pas dans la zone utilisable. Une pièce réduite ne s'assemblerait plus : agrandissez la plaque ou réduisez la boîte.</Notice>}
              {!blocked && fit.ratio > 1 && <Notice>Les pièces ont plus de surface que la plaque : elles ne tiendront pas toutes ensemble. Découpez en plusieurs fois ou agrandissez la plaque.</Notice>}
              {!blocked && fit.ratio > 0.65 && fit.ratio <= 1 && <Notice>La plaque sera presque pleine : des pièces à doigts s'imbriquent rarement au-delà de 70 % de la surface. L'imbrication automatique dira si tout rentre ; sinon, les pièces en trop seront mises de côté.</Notice>}
              {result.warnings.map((w) => <Notice key={w}>{w}</Notice>)}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-3">
          <label className="flex cursor-pointer items-center gap-2 text-[12.5px] text-muted">
            <input type="checkbox" checked={autoNest} onChange={(e) => setAutoNest(e.target.checked)} className="accent-[#12D6C5]" />
            Ranger automatiquement les pièces sur la plaque
          </label>
          <div className="flex gap-2">
            <Btn variant="ghost" icon={<RotateCcw size={15} />} onClick={reset} title={`Valeurs de départ (${DEFAULT_BOX.width} × ${DEFAULT_BOX.depth} × ${DEFAULT_BOX.height} mm)`}>Réinitialiser</Btn>
            <Btn onClick={close}>Annuler</Btn>
            <Btn variant="primary" disabled={blocked} loading={busy} onClick={() => void add()}>Ajouter à la plaque</Btn>
          </div>
        </div>
      </div>
    </div>
  )
}
