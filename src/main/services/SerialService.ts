import { SerialPort } from 'serialport'
import type { PortInfo } from '../../shared/laser'
import type { SerialLike, Transport } from './transport'
import { EmulatorTransport, SIM_PORT_PATH } from '../dev/GrblEmulator'

/** Accès au port série (le seul endroit qui touche au matériel). L'interface n'y accède jamais directement. */
class RealTransport implements Transport {
  private port: SerialPort
  private dataCb: (c: string) => void = () => undefined
  private closeCb: (e?: Error) => void = () => undefined
  private closed = false
  constructor(path: string, baud: number) {
    this.port = new SerialPort({ path, baudRate: baud, dataBits: 8, parity: 'none', stopBits: 1, autoOpen: false })
    this.port.on('data', (b: Buffer) => this.dataCb(b.toString('latin1')))
    this.port.on('error', (e: Error) => this.fire(e))
    this.port.on('close', (e?: Error | null) => this.fire(e ?? undefined))
  }
  private fire(e?: Error): void {
    if (this.closed) return
    this.closed = true
    this.closeCb(e)
  }
  open(): Promise<void> {
    return new Promise((res, rej) => this.port.open((e) => (e ? rej(e) : res())))
  }
  write(data: string): void {
    if (!this.port.isOpen) throw new Error('Port fermé.')
    this.port.write(Buffer.from(data, 'latin1'))
  }
  close(): Promise<void> {
    return new Promise((res) => {
      this.closed = true
      if (!this.port.isOpen) return res()
      this.port.close(() => res())
    })
  }
  onData(cb: (c: string) => void): void { this.dataCb = cb }
  onClose(cb: (e?: Error) => void): void { this.closeCb = cb }
}

export class SerialService implements SerialLike {
  /** `simulator` ajoute un port d'émulateur, toujours étiqueté comme tel : uniquement pour le développement. */
  constructor(private readonly simulator = false) {}

  async listPorts(): Promise<PortInfo[]> {
    const real = await SerialPort.list()
    const ports: PortInfo[] = real.map((p) => ({
      path: p.path,
      label: p.friendlyName || [p.manufacturer, p.path].filter(Boolean).join(' · ') || p.path,
      manufacturer: p.manufacturer ?? null,
      vendorId: p.vendorId ?? null,
      productId: p.productId ?? null,
      simulated: false
    }))
    if (this.simulator) ports.unshift({ path: SIM_PORT_PATH, label: 'ÉMULATEUR GRBL (test) — pas une vraie machine', manufacturer: null, vendorId: null, productId: null, simulated: true })
    return ports
  }

  createTransport(path: string, baud: number): Transport {
    if (path === SIM_PORT_PATH) {
      if (!this.simulator) throw new Error("L'émulateur n'est pas activé.")
      return new EmulatorTransport()
    }
    return new RealTransport(path, baud)
  }
}
