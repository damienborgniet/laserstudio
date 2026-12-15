import { Hammer } from 'lucide-react'
import { Badge } from '@/components/ui'

export function Placeholder({ title, phase, text }: { title: string; phase: string; text: string }): JSX.Element {
  return (
    <div className="grid h-full place-items-center p-6">
      <div className="fade-in max-w-md rounded-xl border border-dashed border-line bg-panel/60 p-8 text-center">
        <span className="mx-auto mb-4 grid size-12 place-items-center rounded-xl bg-panel2 text-muted">
          <Hammer size={22} />
        </span>
        <h1 className="text-[17px] font-semibold">{title}</h1>
        <div className="mt-2">
          <Badge tone="muted">Pas encore développé · {phase}</Badge>
        </div>
        <p className="mt-3 text-[13px] leading-relaxed text-muted">{text}</p>
      </div>
    </div>
  )
}
