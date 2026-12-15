/** Contrat IPC entre le renderer et le process principal (exposé par le preload). */
export interface OpenedFile {
  name: string
  content: string
}

export interface AtelierApi {
  /** Ouvre le sélecteur de fichiers natif et renvoie le contenu texte des SVG choisis. */
  openSvgFiles(): Promise<OpenedFile[]>
}

export const IPC = {
  openSvgFiles: 'files:open-svg'
} as const
