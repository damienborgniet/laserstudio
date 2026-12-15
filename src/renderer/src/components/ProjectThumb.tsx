import { cx } from './ui'

/** Miniature d'un projet : SVG texte rendu via <img> (aucun script ne peut s'exécuter dans une image). */
export function ProjectThumb({ svg, className }: { svg: string | null; className?: string }): JSX.Element {
  return (
    <div className={cx('grid place-items-center overflow-hidden rounded-lg border border-line bg-bg/70', className)}>
      {svg ? <img alt="" className="size-full object-contain p-3" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} /> : <span className="text-[11px] text-muted">Aucun aperçu</span>}
    </div>
  )
}
