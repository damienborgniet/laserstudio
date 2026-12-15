import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Info, Loader2, X, XCircle } from 'lucide-react'
import { useStore } from '@/store'

export const cx = (...c: Array<string | false | null | undefined>): string => c.filter(Boolean).join(' ')

export function Panel({ title, icon, actions, children, className }: { title?: ReactNode; icon?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }): JSX.Element {
  return (
    <section className={cx('rounded-xl border border-line bg-panel shadow-panel', className)}>
      {title && (
        <header className="flex items-center justify-between px-3.5 pt-3 pb-2">
          <h2 className="flex items-center gap-2 text-[13px] font-semibold text-ink">
            {icon}
            {title}
          </h2>
          {actions}
        </header>
      )}
      {children}
    </section>
  )
}

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost'
interface BtnProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  loading?: boolean
  icon?: ReactNode
}
const variants: Record<Variant, string> = {
  primary: 'bg-accent text-[#06201d] font-semibold hover:brightness-110 active:brightness-90 shadow-glow',
  secondary: 'bg-panel2 border border-line text-ink hover:border-accent/60 hover:bg-[#2c3643] active:bg-[#232a34]',
  danger: 'bg-danger text-white font-semibold hover:brightness-110 active:brightness-90',
  ghost: 'text-muted hover:text-ink hover:bg-panel2 active:bg-[#232a34]'
}
export function Btn({ variant = 'secondary', loading, icon, children, className, disabled, ...p }: BtnProps): JSX.Element {
  return (
    <button
      {...p}
      disabled={disabled || loading}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-lg px-3 h-9 text-[13px] transition-all duration-150 select-none',
        'disabled:opacity-40 disabled:cursor-not-allowed disabled:shadow-none disabled:hover:brightness-100',
        variants[variant],
        className
      )}
    >
      {loading ? <Loader2 size={16} className="animate-[spin_1s_linear_infinite]" /> : icon}
      {children}
    </button>
  )
}

export function IconBtn({ active, className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }): JSX.Element {
  return (
    <button
      {...p}
      className={cx(
        'grid place-items-center size-8 rounded-lg transition-colors duration-150 disabled:opacity-35 disabled:cursor-not-allowed',
        active ? 'bg-accent/15 text-accent ring-1 ring-accent/50' : 'text-muted hover:text-ink hover:bg-panel2 active:bg-[#232a34]',
        className
      )}
    />
  )
}

interface NumProps {
  label?: string
  value: number
  unit?: string
  min?: number
  max?: number
  step?: number
  digits?: number
  disabled?: boolean
  onCommit: (v: number) => void
  className?: string
}
/** Champ numérique : la valeur n'est validée qu'à Entrée / perte de focus ; flèches haut/bas = incrément. */
export function NumField({ label, value, unit, min, max, step = 1, digits = 1, disabled, onCommit, className }: NumProps): JSX.Element {
  const fmt = (v: number): string => String(Number(v.toFixed(digits)))
  const [text, setText] = useState(fmt(value))
  const [focus, setFocus] = useState(false)
  useEffect(() => {
    if (!focus) setText(fmt(value))
  }, [value, focus]) // eslint-disable-line react-hooks/exhaustive-deps

  const commit = (raw: string): void => {
    const n = parseFloat(raw.replace(',', '.'))
    if (!Number.isFinite(n)) return setText(fmt(value))
    const c = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n))
    onCommit(c)
    setText(fmt(c))
  }
  return (
    <label className={cx('flex items-center gap-2', className)}>
      {label && <span className="w-14 shrink-0 text-muted">{label}</span>}
      <span
        className={cx(
          'flex flex-1 items-center rounded-lg border bg-bg/60 px-2.5 h-8 transition-colors',
          disabled ? 'border-line/50 opacity-50' : focus ? 'border-accent' : 'border-line hover:border-muted/60'
        )}
      >
        <input
          type="text"
          inputMode="decimal"
          disabled={disabled}
          value={text}
          onFocus={(e) => {
            setFocus(true)
            e.currentTarget.select()
          }}
          onBlur={() => {
            setFocus(false)
            commit(text)
          }}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
            if (e.key === 'Escape') {
              setText(fmt(value))
              ;(e.target as HTMLInputElement).blur()
            }
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault()
              const n = (parseFloat(text.replace(',', '.')) || 0) + (e.key === 'ArrowUp' ? step : -step)
              commit(String(n))
            }
          }}
          className="w-full min-w-0 bg-transparent text-right text-ink outline-none"
        />
        {unit && <span className="ml-1.5 text-muted">{unit}</span>}
      </span>
    </label>
  )
}

export function Toggle({ checked, onChange, disabled }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }): JSX.Element {
  return (
    <button
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx('relative h-5 w-9 rounded-full transition-colors disabled:opacity-40', checked ? 'bg-accent' : 'bg-line')}
    >
      <span className={cx('absolute top-0.5 size-4 rounded-full bg-white transition-all', checked ? 'left-[18px]' : 'left-0.5')} />
    </button>
  )
}

export function Badge({ children, tone = 'warn' }: { children: ReactNode; tone?: 'warn' | 'accent' | 'muted' }): JSX.Element {
  const t = { warn: 'bg-warn/15 text-warn border-warn/40', accent: 'bg-accent/15 text-accent border-accent/40', muted: 'bg-panel2 text-muted border-line' }[tone]
  return <span className={cx('inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium', t)}>{children}</span>
}

export function Notice({ children, tone = 'warn' }: { children: ReactNode; tone?: 'warn' | 'danger' }): JSX.Element {
  return (
    <div className={cx('flex items-center gap-2.5 rounded-lg border px-3 py-2 text-[12.5px]', tone === 'warn' ? 'border-warn/50 bg-warn/10 text-[#f6c08f]' : 'border-danger/50 bg-danger/10 text-[#f2a0a0]')}>
      <AlertTriangle size={16} className={tone === 'warn' ? 'text-warn shrink-0' : 'text-danger shrink-0'} />
      <span>{children}</span>
    </div>
  )
}

export function Toasts(): JSX.Element {
  const toasts = useStore((s) => s.toasts)
  const dismiss = useStore((s) => s.dismissToast)
  const icon = { info: <Info size={16} className="text-accent" />, success: <CheckCircle2 size={16} className="text-accent" />, warn: <AlertTriangle size={16} className="text-warn" />, error: <XCircle size={16} className="text-danger" /> }
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[360px] flex-col gap-2">
      {toasts.map((t) => (
        <div key={t.id} className="fade-in pointer-events-auto flex items-start gap-2.5 rounded-lg border border-line bg-panel2 px-3 py-2.5 shadow-panel">
          <span className="mt-0.5">{icon[t.kind]}</span>
          <p className="flex-1 text-[12.5px] leading-snug">{t.text}</p>
          <button onClick={() => dismiss(t.id)} className="text-muted hover:text-ink" aria-label="Fermer">
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  )
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }): JSX.Element {
  useEffect(() => {
    const h = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/55 backdrop-blur-[2px]" onMouseDown={onClose}>
      <div onMouseDown={(e) => e.stopPropagation()} className="fade-in w-[420px] rounded-xl border border-line bg-panel p-5 shadow-panel">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-[15px] font-semibold">{title}</h2>
          <IconBtn onClick={onClose} aria-label="Fermer">
            <X size={16} />
          </IconBtn>
        </div>
        {children}
      </div>
    </div>
  )
}
