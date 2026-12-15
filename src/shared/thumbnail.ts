import type { ProjectElementDoc } from './projects'

const MAX_SHAPES_BYTES = 400 * 1024

/**
 * Miniature SVG d'un projet (texte pur, utilisable côté main et renderer).
 * Les tracés sont inclus tant que le total reste raisonnable ; au-delà, seules les boîtes englobantes sont dessinées.
 */
export function buildThumbnail(sheet: { width: number; height: number }, elements: ProjectElementDoc[]): string {
  const visible = elements.filter((e) => e.visible)
  const full = visible.reduce((n, e) => n + e.markup.length, 0) <= MAX_SHAPES_BYTES
  const n = (v: number): string => String(Math.round(v * 100) / 100)
  const body = visible
    .map((e) => {
      const t = `translate(${n(e.x + e.w / 2)} ${n(e.y + e.h / 2)}) rotate(${n(e.rotation)}) translate(${n(-e.w / 2)} ${n(-e.h / 2)})`
      if (!full) return `<g transform="${t}"><rect width="${n(e.w)}" height="${n(e.h)}" class="b"/></g>`
      return `<g transform="${t}"><svg width="${n(e.w)}" height="${n(e.h)}" viewBox="${e.viewBox.x} ${e.viewBox.y} ${e.viewBox.w} ${e.viewBox.h}" preserveAspectRatio="none" overflow="visible">${e.markup}</svg></g>`
    })
    .join('')
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 ${n(sheet.width + 8)} ${n(sheet.height + 8)}">` +
    `<style>svg *{fill:rgba(18,214,197,.08)!important;stroke:#12d6c5!important;stroke-width:1.2px!important;vector-effect:non-scaling-stroke}.p{fill:rgba(242,138,53,.07)!important;stroke:#f28a35!important;stroke-dasharray:5 3}.b{fill:rgba(18,214,197,.15)!important}</style>` +
    `<rect class="p" width="${n(sheet.width)}" height="${n(sheet.height)}"/>${body}</svg>`
  )
}
