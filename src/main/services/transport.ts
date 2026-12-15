/** Liaison série abstraite : la vraie (serialport) ou, pour les tests, un émulateur. */
export interface Transport {
  open(): Promise<void>
  /** Envoie des octets bruts (texte latin1). Lève une erreur si la liaison est fermée. */
  write(data: string): void
  close(): Promise<void>
  onData(cb: (chunk: string) => void): void
  /** Appelé à la fermeture, volontaire ou non (câble débranché…). */
  onClose(cb: (err?: Error) => void): void
}

export interface SerialLike {
  listPorts(): Promise<import('../../shared/laser').PortInfo[]>
  createTransport(path: string, baud: number): Transport
}
