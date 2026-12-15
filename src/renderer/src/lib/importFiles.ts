import { parseSvg, SvgImportError, type ParsedSvg } from './svg'
import { useStore } from '@/store'
import { IMAGE_FILE, importImageFile } from './image/wizard'

export interface RawFile {
  name: string
  content: string
}

/** Valide chaque fichier, signale les erreurs de façon lisible et ajoute les SVG valides au projet. */
export function importRawFiles(files: RawFile[]): void {
  const { notify, addSvgs } = useStore.getState()
  const ok: ParsedSvg[] = []
  for (const f of files) {
    try {
      ok.push(parseSvg(f.name, f.content))
    } catch (e) {
      notify('error', e instanceof SvgImportError ? e.message : `Impossible de lire « ${f.name} ».`)
    }
  }
  if (ok.length) {
    addSvgs(ok)
    notify('success', ok.length === 1 ? `« ${ok[0].name} » importé (${ok[0].widthMm.toFixed(1)} × ${ok[0].heightMm.toFixed(1)} mm).` : `${ok.length} fichiers importés.`)
  }
}

export async function importFromDialog(): Promise<void> {
  const api = window.atelier
  if (!api) return useStore.getState().notify('error', "L'import par fenêtre n'est disponible que dans l'application Electron. Utilisez le glisser-déposer.")
  importRawFiles(await api.openSvgFiles())
}

export async function importDropped(list: FileList): Promise<void> {
  const files = Array.from(list)
  const svgs = files.filter((f) => /\.svg$/i.test(f.name) || f.type === 'image/svg+xml')
  const photos = files.filter((f) => !svgs.includes(f) && (IMAGE_FILE.test(f.name) || /^image\/(png|jpeg|webp|bmp|gif)$/.test(f.type)))
  if (photos.length) {
    if (photos.length > 1) useStore.getState().notify('info', 'Une photo à la fois : l’assistant s’ouvre pour la première.')
    void importImageFile(photos[0])
  }
  if (svgs.length + photos.length < files.length) useStore.getState().notify('warn', 'Formats acceptés : .svg et photos (PNG, JPEG, WebP, BMP, GIF) ; les autres fichiers sont ignorés.')
  const raw = await Promise.all(svgs.filter((f) => f.size <= 20 * 1024 * 1024).map(async (f) => ({ name: f.name, content: await f.text() })))
  importRawFiles(raw)
}
