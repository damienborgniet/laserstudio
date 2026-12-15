import { useEffect, useMemo, useRef, useState } from 'react'
import { ImageIcon, RotateCcw, Wand2, X } from 'lucide-react'
import { DEFAULT_IMAGE_SETTINGS, IMAGE_MODES, normalizeImageSettings, type ImageSettings } from '@shared/image'
import { useStore } from '@/store'
import { call } from '@/lib/materialsApi'
import { useImageWizard } from '@/lib/image/wizard'
import { lookFor } from '@/lib/image/materialLook'
import { renderPreview, type PreviewKind, type PreviewResult } from '@/lib/image/preview'
import { Btn, cx, IconBtn, Notice, NumField } from './ui'

const fmtTime = (s: number): string => {
  const m = Math.round(s / 60)
  return m < 1 ? `${Math.round(s)} s` : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`
}

function Slider({ label, value, min, max, step = 1, unit = '', disabled, hint, onChange }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; disabled?: boolean; hint?: string; onChange: (v: number) => void }): JSX.Element {
  return (
    <label className={cx('block', disabled && 'opacity-40')} title={hint}>
      <div className="flex justify-between text-[12px]"><span className="text-muted">{label}</span><span className="tabular-nums">{Number(value.toFixed(2))}{unit}</span></div>
      <input type="range" min={min} max={max} step={step} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))} className="mt-1 h-1.5 w-full cursor-pointer accent-[#12D6C5]" />
    </label>
  )
}

const KINDS: Array<{ id: PreviewKind; label: string }> = [
  { id: 'simulation', label: 'Simulation matériau' },
  { id: 'dots', label: 'Points laser' },
  { id: 'original', label: 'Original' }
]

/** Assistant de réglage d'une photo à graver : réglages d'image, aperçu simulé selon le matériau, dimensions. */
export function ImageWizard(): JSX.Element | null {
  const w = useImageWizard()
  const profile = useStore((s) => s.activeProfile)
  const sheet = useStore((s) => s.sheet)
  const notify = useStore((s) => s.notify)
  const [settings, setSettings] = useState<ImageSettings>(DEFAULT_IMAGE_SETTINGS)
  const [widthMm, setWidthMm] = useState(100)
  const [kind, setKind] = useState<PreviewKind>('simulation')
  const [matName, setMatName] = useState<string>('')
  const [gain, setGain] = useState(100)
  const [materials, setMaterials] = useState<string[]>([])
  const [prev, setPrev] = useState<PreviewResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const token = useRef(0)

  // (ré)initialisation à l'ouverture
  useEffect(() => {
    if (!w.open || !w.asset) return
    setSettings(w.asset.settings)
    setWidthMm(w.widthMm)
    setKind('simulation')
    setGain(100)
    setPrev(null)
    setErr(null)
    setMatName(useStore.getState().activeProfile?.materialName ?? '')
    void call('list').then((l) => {
      if (!l) return
      const names = l.map((m) => m.name)
      setMaterials(names)
      // sans profil actif : un bois courant, pour que la simulation ne soit pas neutre
      if (!useStore.getState().activeProfile) setMatName(names.find((n) => /tilleul/i.test(n)) ?? names.find((n) => /contreplaqu/i.test(n)) ?? names[0] ?? '')
    })
  }, [w.open, w.asset, w.widthMm])

  const look = useMemo(() => lookFor(matName), [matName])
  const asset = w.asset

  // aperçu, recalculé quand un réglage change (léger délai pour suivre un curseur)
  useEffect(() => {
    if (!w.open || !asset) return
    const my = ++token.current
    setBusy(true)
    const t = setTimeout(() => {
      renderPreview(asset, settings, widthMm, look, gain / 100, kind)
        .then((r) => { if (token.current === my) { setPrev(r); setErr(null); setBusy(false) } })
        .catch(() => { if (token.current === my) { setErr("Impossible de calculer l'aperçu."); setBusy(false) } })
    }, 90)
    return () => clearTimeout(t)
  }, [w.open, asset, settings, widthMm, look, gain, kind])

  if (!w.open || !asset) return null
  const ratio = asset.source.heightPx / asset.source.widthPx
  const heightMm = widthMm * ratio
  const upd = (p: Partial<ImageSettings>): void => setSettings((s) => normalizeImageSettings({ ...s, ...p }))
  const eng = profile?.profile.engraving
  const passes = Math.max(1, eng?.passes || 1)
  const cols = Math.round(widthMm / settings.lineInterval), rows = Math.round(heightMm / settings.lineInterval)
  const estSeconds = eng && eng.speed > 0 ? ((rows * (widthMm + 2 * settings.overscan)) / eng.speed) * 60 * passes : null
  const tooBig = cols * rows > 12_000_000
  const area = { w: sheet.width - 2 * sheet.margin, h: sheet.height - 2 * sheet.margin }
  const fits = widthMm <= area.w + 1e-6 && heightMm <= area.h + 1e-6
  const modeInfo = IMAGE_MODES.find((m) => m.id === settings.mode)!

  const apply = (): void => {
    if (tooBig) return
    const finalAsset = { ...asset, settings }
    if (w.mode === 'edit' && w.elementId) {
      const s = useStore.getState()
      s.checkpoint()
      s.patch(w.elementId, { image: finalAsset })
    } else {
      const name = asset.source.fileName.replace(/\.[^.]+$/, '') || 'Photo'
      useStore.getState().addImage(finalAsset, name, widthMm)
      notify('success', `« ${name} » ajoutée à la plaque pour gravure.`)
    }
    w.close()
  }

  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/60 backdrop-blur-[2px]" onMouseDown={w.close}>
      <div onMouseDown={(e) => e.stopPropagation()} className="fade-in flex h-[min(780px,94vh)] w-[min(1200px,96vw)] flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-panel">
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold"><ImageIcon size={17} className="text-accent" /> {w.mode === 'edit' ? 'Réglages de la photo' : 'Graver une photo'}</h2>
          <IconBtn onClick={w.close} aria-label="Fermer"><X size={16} /></IconBtn>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-[1fr_340px]">
          <div className="flex min-h-0 min-w-0 flex-col gap-3 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex gap-1 rounded-lg border border-line bg-bg/40 p-1">
                {KINDS.map((k) => (
                  <button key={k.id} onClick={() => setKind(k.id)} className={cx('h-7 rounded-md px-3 text-[12.5px] font-medium transition-colors', kind === k.id ? 'bg-accent text-[#06201d]' : 'text-muted hover:text-ink')}>{k.label}</button>
                ))}
              </div>
              {kind === 'simulation' && (
                <div className="ml-auto flex items-center gap-2 text-[12px]">
                  <span className="text-muted">Matériau</span>
                  <select value={matName} onChange={(e) => setMatName(e.target.value)} aria-label="Matériau de la simulation" className="h-8 max-w-[210px] rounded-lg border border-line bg-bg/60 px-2 text-[12.5px] outline-none focus:border-accent">
                    {matName && !materials.includes(matName) && <option value={matName}>{matName}</option>}
                                        {materials.map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
              )}
            </div>

            <div className="relative grid min-h-0 flex-1 place-items-center overflow-hidden rounded-lg border border-line bg-[#0f1318]">
              {prev && <img src={prev.url} alt="Aperçu" className={cx('max-h-full max-w-full object-contain transition-opacity', busy && 'opacity-70')} style={{ imageRendering: 'auto' }} />}
              {!prev && !err && <span className="text-muted">Calcul de l'aperçu…</span>}
              {err && <span className="text-danger">{err}</span>}
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[12px] text-muted">
              <span>Image : {asset.source.widthPx} × {asset.source.heightPx} px</span>
              <span>Plaque : {Math.round(widthMm * 10) / 10} × {Math.round(heightMm * 10) / 10} mm</span>
              <span>Points laser : {cols} × {rows}</span>
              {prev && kind !== 'original' && <span>Densité gravée : {Math.round(prev.coverage * 100)} %</span>}
              <span>{estSeconds === null ? 'Durée : renseignez la vitesse de gravure du profil' : `Durée au plus : ≈ ${fmtTime(estSeconds)} (estimation)`}</span>
            </div>
            {kind === 'simulation' && (
              <p className="text-[11.5px] leading-snug text-muted">
                Simulation indicative ({look.label}) : l'effet réel dépend de la puissance, de la vitesse, de la mise au point et du lot de matériau. <b className="text-ink">Testez toujours sur une chute</b> avant la pièce.
              </p>
            )}
          </div>

          <aside className="flex min-h-0 flex-col gap-3.5 overflow-y-auto border-l border-line bg-bg/30 p-4 text-[12.5px]">
            <div>
              <div className="mb-1 text-muted">Méthode</div>
              <select value={settings.mode} onChange={(e) => upd({ mode: e.target.value as ImageSettings['mode'] })} aria-label="Méthode de gravure" className="h-8 w-full rounded-lg border border-line bg-bg/60 px-2 outline-none focus:border-accent">
                {IMAGE_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
              <p className="mt-1 text-[11.5px] leading-snug text-muted">{modeInfo.hint}</p>
            </div>

            <Slider label="Luminosité" value={settings.brightness} min={-100} max={100} onChange={(v) => upd({ brightness: v })} />
            <Slider label="Contraste" value={settings.contrast} min={-100} max={100} onChange={(v) => upd({ contrast: v })} />
            <Slider label="Gamma (tons moyens)" value={settings.gamma} min={0.3} max={3} step={0.05} onChange={(v) => upd({ gamma: v })} hint="Au-dessus de 1, les tons moyens s'éclaircissent." />
            <Slider label="Seuil" value={settings.threshold} min={0} max={255} disabled={settings.mode !== 'threshold'} hint="Mode noir et blanc : plus le seuil est haut, plus on grave." onChange={(v) => upd({ threshold: v })} />
            <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" checked={settings.invert} onChange={(e) => upd({ invert: e.target.checked })} className="accent-[#12D6C5]" /> Inverser (graver les zones claires)</label>

            {settings.mode === 'grayscale' && (
              <>
                <Slider label="Niveaux de puissance" value={settings.levels} min={2} max={64} onChange={(v) => upd({ levels: v })} hint="Moins de niveaux : programme plus court et plus rapide." />
                <Slider label="Puissance minimale" value={settings.powerFloorPct} min={0} max={80} unit=" %" onChange={(v) => upd({ powerFloorPct: v })} hint="En % de la puissance du profil : relève les tons clairs sous le seuil de marquage du matériau." />
              </>
            )}

            <div className="space-y-1.5 border-t border-line pt-3">
              <NumField label="Largeur" unit="mm" digits={1} min={5} max={2000} value={widthMm} disabled={w.mode === 'edit'} onCommit={setWidthMm} />
              <div className="flex items-center gap-2"><span className="w-14 shrink-0 text-muted">Hauteur</span><span className="tabular-nums">{Math.round(heightMm * 10) / 10} mm</span><span className="text-[11px] text-muted">(proportions conservées)</span></div>
              <NumField label="Intervalle" unit="mm" digits={3} step={0.01} min={0.03} max={1} value={settings.lineInterval} onCommit={(v) => upd({ lineInterval: v })} />
              <NumField label="Marge" unit="mm" digits={1} min={0} max={10} value={settings.overscan} onCommit={(v) => upd({ overscan: v })} />
              <p className="text-[11px] leading-snug text-muted">Intervalle : distance entre deux lignes (plus petit = plus fin, mais plus long). Marge : course de lancement avant et après chaque ligne.</p>
            </div>

            {kind === 'simulation' && <Slider label="Intensité de la simulation" value={gain} min={40} max={160} unit=" %" onChange={setGain} hint="Pour comparer un rendu plus ou moins marqué. N'agit pas sur le G-code." />}

            <div className="rounded-lg border border-line px-3 py-2 text-[12px]">
              <div className="mb-1 text-muted">Réglages machine (profil actif)</div>
              {eng && eng.power > 0 && eng.speed > 0 ? (
                <div className="tabular-nums">{profile?.materialName} {profile?.thicknessMm} mm : {eng.power} % · {eng.speed} mm/min · {passes} passe{passes > 1 ? 's' : ''}</div>
              ) : (
                <div className="text-warn">Aucun profil de gravure complet. Choisissez-en un dans Matériaux (« Utiliser ce profil ») avant de lancer.</div>
              )}
            </div>
            {tooBig && <Notice tone="danger">Trop de points ({Math.round((cols * rows) / 1e5) / 10} millions) : augmentez l'intervalle ou réduisez la largeur.</Notice>}
            {!fits && w.mode === 'new' && <Notice>Plus grande que la zone utilisable ({Math.round(area.w)} × {Math.round(area.h)} mm) : elle sera réduite à l'ajout.</Notice>}
            {settings.mode === 'grayscale' && <Notice>Les niveaux de gris varient la puissance en cours de ligne : cela suppose le mode laser du contrôleur ($32=1), non vérifié sur ce Falcon 2.</Notice>}

            <div className="mt-auto flex flex-wrap gap-2 pt-1">
              <Btn icon={<Wand2 size={14} />} onClick={() => upd({ ...autoFromSource(asset.settings) })} title="Revenir aux réglages d'ouverture">Réglage auto</Btn>
              <Btn icon={<RotateCcw size={14} />} onClick={() => setSettings(DEFAULT_IMAGE_SETTINGS)}>Réinitialiser</Btn>
            </div>
          </aside>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-3">
          <p className="text-[11.5px] text-muted">Rien n'est envoyé au laser depuis cet écran.</p>
          <div className="flex gap-2">
            <Btn onClick={w.close}>Annuler</Btn>
            <Btn variant="primary" disabled={tooBig} onClick={apply}>{w.mode === 'edit' ? 'Appliquer' : 'Ajouter à la plaque'}</Btn>
          </div>
        </div>
      </div>
    </div>
  )
}

/** Réglages d'ouverture de l'assistant (luminosité/contraste automatiques calculés à l'import). */
const autoFromSource = (s: ImageSettings): Pick<ImageSettings, 'brightness' | 'contrast'> => ({ brightness: s.brightness, contrast: s.contrast })
