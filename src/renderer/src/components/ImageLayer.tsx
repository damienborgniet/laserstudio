import { useEffect, useState } from 'react'
import { useStore, type LaserElement } from '@/store'
import { lookFor } from '@/lib/image/materialLook'
import { renderPreview } from '@/lib/image/preview'

/** Aperçu simulé d'une photo sur la plaque (dans le repère local de l'élément, avant rotation). */
export function ImageLayer({ el }: { el: LaserElement }): JSX.Element | null {
  const mat = useStore((s) => s.activeProfile?.materialName)
  const [url, setUrl] = useState<string | null>(null)
  const image = el.image
  useEffect(() => {
    if (!image) return
    let alive = true
    const t = setTimeout(() => {
      renderPreview(image, image.settings, el.w, lookFor(mat), 1, 'simulation', 520)
        .then((r) => { if (alive) setUrl(r.url) })
        .catch(() => undefined)
    }, 120)
    return () => { alive = false; clearTimeout(t) }
  }, [image, el.w, mat])
  if (!url) return null
  return <image href={url} x={0} y={0} width={el.w} height={el.h} preserveAspectRatio="none" pointerEvents="none" />
}
