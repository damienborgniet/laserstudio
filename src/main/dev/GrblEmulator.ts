/**
 * ÉMULATEUR GRBL — OUTIL DE TEST UNIQUEMENT.
 *
 * Reproduit le comportement documenté de GRBL 1.1 (tampon de réception de 128 octets, planificateur de 15 blocs,
 * « ok » renvoyé quand la ligne entre dans le planificateur, commandes temps réel ? ! ~ Ctrl-X, rapports d'état,
 * erreurs et alarmes). Ce n'est PAS le firmware du Falcon 2 : ses réponses sont celles de la documentation GRBL,
 * jamais des mesures sur la vraie machine. Activé seulement par LASERSTUDIO_SIM=1 ; l'interface l'étiquette
 * en permanence comme simulation.
 */
import type { Transport } from '../services/transport'

export const SIM_PORT_PATH = 'SIMULATEUR'

export interface EmulatorOptions {
  /** Durée d'exécution d'un bloc de mouvement (ms). */
  blockMs?: number
  /** Ne répond jamais (port qui n'est pas un contrôleur). */
  silent?: boolean
  /** N'envoie pas la bannière à l'ouverture. */
  noBanner?: boolean
  /** Renvoie error:N pour toute ligne contenant ce motif. */
  failOn?: { pattern: RegExp; code: number }
  /** Remplace des réglages `$n` (ex. `{ 32: 0 }` pour un contrôleur sans mode laser). */
  settings?: Record<number, number>
}

const SETTINGS: Array<[number, number]> = [
  [0, 10], [1, 25], [2, 0], [3, 0], [4, 0], [5, 0], [6, 0], [10, 1], [11, 0.01], [12, 0.002], [13, 0], [20, 0], [21, 0], [22, 0],
  [23, 0], [24, 25], [25, 500], [26, 250], [27, 1], [30, 1000], [31, 0], [32, 1], [100, 80], [101, 80], [102, 250],
  [110, 6000], [111, 6000], [112, 500], [120, 500], [121, 500], [122, 10], [130, 400], [131, 415], [132, 200]
]

export class EmulatorTransport implements Transport {
  private dataCb: (c: string) => void = () => undefined
  private closeCb: (e?: Error) => void = () => undefined
  private opened = false
  private rxLine = ''
  private pending: string[] = []
  private planner: Array<{ x: number; y: number }> = []
  private executing = false
  private hold = false
  private timer: ReturnType<typeof setTimeout> | undefined
  private x = 0
  private y = 0
  private feed = 0
  private spindle = 0
  private alarm = false
  private modal = { absolute: true }
  private offX = 0
  private offY = 0
  private air = false
  private reports = 0
  /** Le laser est-il « allumé » (au sens du dernier M3/M4 avec S > 0, pas de simulation optique) ? */
  private laserOn = false
  private readonly blockMs: number
  /** Lignes reçues, pour les tests. */
  readonly received: string[] = []

  constructor(private readonly opts: EmulatorOptions = {}) {
    this.blockMs = opts.blockMs ?? 20
  }

  async open(): Promise<void> {
    this.opened = true
    if (!this.opts.noBanner && !this.opts.silent) setTimeout(() => this.out("\r\nGrbl 1.1h ['$' for help]\r\n"), 20)
  }
  async close(): Promise<void> {
    this.opened = false
    clearTimeout(this.timer)
    this.closeCb()
  }
  onData(cb: (c: string) => void): void { this.dataCb = cb }
  onClose(cb: (e?: Error) => void): void { this.closeCb = cb }

  /** Le contrôleur cesse de répondre (gel du firmware, câble défectueux). */
  mute(): void {
    this.opts.silent = true
  }

  /** Simule un câble débranché. */
  unplug(): void {
    this.opened = false
    clearTimeout(this.timer)
    this.closeCb(new Error('Périphérique retiré.'))
  }

  write(data: string): void {
    if (!this.opened) throw new Error('Port fermé.')
    if (this.opts.silent) return
    for (const ch of data) {
      if (ch === '?') this.out(this.statusLine() + '\r\n')
      else if (ch === '!') { if (this.executing || this.planner.length) this.hold = true }
      else if (ch === '~') { if (this.hold) { this.hold = false; this.runNext() } }
      else if (ch === '\x18') this.reset()
      else if (ch === '\n') { const l = this.rxLine.replace(/\r/g, ''); this.rxLine = ''; this.pending.push(l); this.feedLines() }
      else this.rxLine += ch
    }
  }

  private out(s: string): void {
    if (this.opened) this.dataCb(s)
  }

  private state(): string {
    if (this.alarm) return 'Alarm'
    if (this.hold) return 'Hold:0'
    if (this.executing || this.planner.length) return 'Run'
    return 'Idle'
  }
  private statusLine(): string {
    const rx = Math.max(0, 127 - this.rxLine.length)
    const wco = this.reports++ % 10 === 0 ? `|WCO:${this.offX.toFixed(3)},${this.offY.toFixed(3)},0.000` : ''
    const acc = this.air || this.laserOn ? `|A:${this.laserOn ? 'S' : ''}${this.air ? 'F' : ''}` : ''
    return `<${this.state()}|MPos:${this.x.toFixed(3)},${this.y.toFixed(3)},0.000|Bf:${15 - this.planner.length},${rx}|FS:${this.feed},${this.spindle}${wco}${acc}>`
  }

  private reset(): void {
    const moving = this.executing && !this.hold
    clearTimeout(this.timer)
    this.executing = false
    this.hold = false
    this.planner = []
    this.pending = []
    this.rxLine = ''
    this.spindle = 0
    this.laserOn = false
    this.alarm = moving
    if (moving) this.out('ALARM:3\r\n')
    setTimeout(() => this.out("\r\nGrbl 1.1h ['$' for help]\r\n"), 10)
  }

  /** Traite les lignes en attente tant que le planificateur a de la place (sinon « ok » différé, comme GRBL). */
  private feedLines(): void {
    while (this.pending.length) {
      const isMotion = /^\s*G0?[0-3]\b/i.test(this.pending[0]) && /[XY]/i.test(this.pending[0])
      if (isMotion && this.planner.length >= 15) return
      this.process(this.pending.shift()!)
    }
  }

  private process(raw: string): void {
    this.received.push(raw)
    const line = raw.replace(/\([^)]*\)/g, '').replace(/;.*$/, '').trim()
    if (raw.length > 80) return this.out('error:11\r\n')
    if (this.opts.failOn?.pattern.test(line)) return this.out(`error:${this.opts.failOn.code}\r\n`)
    if (line === '') return this.out('ok\r\n')
    if (line.startsWith('$')) {
      if (line === '$$') return this.out(SETTINGS.map(([k, v]) => `$${k}=${(this.opts.settings?.[k] ?? v).toFixed(3)}`).join('\r\n') + '\r\nok\r\n')
      if (line === '$I') return this.out('[VER:1.1h.EMULATEUR:]\r\n[OPT:V,15,128]\r\nok\r\n')
      if (line === '$X') { this.alarm = false; return this.out('[MSG:Caution: Unlocked]\r\nok\r\n') }
      if (line.startsWith('$J=')) {
        if (this.alarm) return this.out('error:9\r\n')
        const w = line.slice(3).toUpperCase()
        const rel = /G91/.test(w)
        const num = (c: string): number | null => { const m = new RegExp(c + '([-+]?\\d*\\.?\\d+)').exec(w); return m ? parseFloat(m[1]) : null }
        const jx = num('X'), jy = num('Y')
        const tx = jx === null ? this.x : rel ? this.x + jx : jx + this.offX
        const ty = jy === null ? this.y : rel ? this.y + jy : jy + this.offY
        if (tx < 0 || ty < 0 || tx > 400 || ty > 415) return this.out('error:15\r\n')
        this.planner.push({ x: tx, y: ty })
        this.runNext()
        return this.out('ok\r\n')
      }
      if (line === '$#') return this.out('[G54:0.000,0.000,0.000]\r\nok\r\n')
      return this.out('error:3\r\n')
    }
    if (this.alarm) return this.out('error:9\r\n')
    if (/^G10\s*L20\s*P1\b/i.test(line)) {
      const gx = /X([-+]?\d*\.?\d+)/i.exec(line), gy = /Y([-+]?\d*\.?\d+)/i.exec(line)
      if (gx) this.offX = this.x - parseFloat(gx[1])
      if (gy) this.offY = this.y - parseFloat(gy[1])
      return this.out('ok\r\n')
    }
    // Position PLANIFIÉE (fin du dernier bloc en file), comme GRBL : un axe non précisé garde sa valeur modale,
    // même si la tête n'a pas encore fini les mouvements précédents.
    const tail = this.planner[this.planner.length - 1]
    const px = tail ? tail.x : this.x, py = tail ? tail.y : this.y
    let tx = px, ty = py, motion = false
    for (const w of line.toUpperCase().match(/[A-Z][-+]?\d*\.?\d*/g) ?? []) {
      const c = w[0], v = parseFloat(w.slice(1))
      if (c === 'G') {
        if (v === 90) this.modal.absolute = true
        else if (v === 91) this.modal.absolute = false
        else if ([0, 1].includes(v)) motion = true
        else if (![21, 17, 94, 54, 4].includes(v)) return this.out('error:20\r\n')
      } else if (c === 'M') {
        if (v === 3 || v === 4) { this.spindle = this.spindle || 1; this.laserOn = true }
        else if (v === 5) { this.spindle = 0; this.laserOn = false }
        else if (v === 8) this.air = true
        else if (v === 9) this.air = false
        else if (![2, 7].includes(v)) return this.out('error:20\r\n')
      } else if (c === 'X') tx = this.modal.absolute ? v + this.offX : px + v
      else if (c === 'Y') ty = this.modal.absolute ? v + this.offY : py + v
      else if (c === 'F') this.feed = v
      else if (c === 'S') this.spindle = v
      else if (!['Z', 'N', 'P', 'L', 'I', 'J', 'K', 'R'].includes(c)) return this.out('error:1\r\n')
    }
    if (motion && (tx !== px || ty !== py)) {
      if (tx < 0 || ty < 0 || tx > 400 || ty > 415) return this.out('error:15\r\n')
      this.planner.push({ x: tx, y: ty })
      this.runNext()
    }
    this.out('ok\r\n')
  }

  private runNext(): void {
    if (this.executing || this.hold || !this.planner.length) return
    this.executing = true
    this.timer = setTimeout(() => {
      const b = this.planner.shift()!
      this.x = b.x
      this.y = b.y
      this.executing = false
      this.runNext()
      this.feedLines()
    }, this.blockMs)
  }
}
