/**
 * LaserService : connexion, état de la machine, file de commandes et envoi de travaux (protocole GRBL).
 *
 * Principes de sécurité :
 *  - une seule commande « de contrôle » en vol à la fois ; les lignes d'un travail sont envoyées par comptage
 *    de caractères (tampon de réception du contrôleur), jamais plus vite que ses « ok » ne le permettent ;
 *  - aucune ligne invalide (« $ », caractères temps réel, trop longue) n'est transmise ;
 *  - toute erreur du contrôleur pendant un travail l'arrête (gel + réinitialisation) ;
 *  - une perte de communication est signalée et n'est JAMAIS suivie d'une reprise automatique ;
 *  - un arrêt logiciel n'est pas un arrêt d'urgence : la machine doit garder son propre dispositif.
 */
import { EventEmitter } from 'node:events'
import { randomUUID } from 'node:crypto'
import { MANUAL, STATUS_LABEL, type ConnectionState, type JobEnd, type JobSnapshot, type LaserSnapshot, type MachineInfo, type MachineStatus, type PortInfo, type PreparedJob, type StatusReport } from '../../shared/laser'
import { validateProgram, type ProgramLimits } from '../../shared/gcode'
import { estimateJob, lineSeconds } from '../../shared/job'
import { alarmText, cleanLine, errorText, isBanner, isFeedback, isOk, parseAlarm, parseError, parseOpt, parseSetting, parseStatus, rejectLine, RT } from './grbl'
import type { SerialLike, Transport } from './transport'

export class LaserError extends Error {}

export interface LaserOptions {
  statusIntervalMs?: number
  /** Silence total toléré avant de déclarer la communication perdue. */
  silenceTimeoutMs?: number
  handshakeTimeoutMs?: number
  commandTimeoutMs?: number
}

interface InFlight {
  kind: 'cmd' | 'job'
  line: string
  bytes: number
  lines: string[]
  resolve: (lines: string[]) => void
  reject: (e: Error) => void
  timer?: ReturnType<typeof setTimeout>
}

const LOG_MAX = 200
/** Durée de validité d'un programme validé : au-delà, il faut le préparer de nouveau (l'état de la machine a pu changer). */
const PREPARED_TTL_MS = 10 * 60_000
const DEFAULT_RX = 127

export class LaserService extends EventEmitter {
  private transport: Transport | null = null
  private buf = ''
  private connection: ConnectionState = 'disconnected'
  private port: PortInfo | null = null
  private report: StatusReport | null = null
  private info: MachineInfo | null = null
  private lastError: string | null = null
  private warnings: string[] = []
  private log: LaserSnapshot['log'] = []
  private inflight: InFlight[] = []
  private cmdQueue: Array<{ line: string; resolve: (l: string[]) => void; reject: (e: Error) => void }> = []
  private job: {
    lines: string[]; next: number; acked: number; paused: boolean; done: () => void; fail: (e: Error) => void; running: boolean
    /** Durée cumulée prévue à la fin de chaque ligne (s). */
    cum: number[]
    startedAt: number
    pausedAt: number | null
    pausedMs: number
    endedAt: number | null
    ended: JobEnd | null
  } | null = null
  private prepared: { token: string; lines: string[]; at: number } | null = null
  private lastRx = 0
  private poll: ReturnType<typeof setInterval> | undefined
  private intentionalClose = false
  private banner: string | null = null
  private beam: number | null = null
  private air: boolean | null = null
  private bannerWaiters: Array<() => void> = []
  private statusWaiters: Array<(r: StatusReport) => void> = []
  private o: Required<LaserOptions>

  constructor(private readonly serial: SerialLike, opts: LaserOptions = {}) {
    super()
    this.o = { statusIntervalMs: 250, silenceTimeoutMs: 3000, handshakeTimeoutMs: 3000, commandTimeoutMs: 5000, ...opts }
  }

  // ---------------------------------------------------------------- état
  status(): MachineStatus {
    if (this.connection === 'disconnected') return 'disconnected'
    if (this.connection === 'error') return 'error'
    const s = this.report?.state
    if (!s) return 'connected'
    if (s === 'Alarm' || s === 'Door') return 'error'
    if (s === 'Hold') return 'paused'
    if (s === 'Run' || s === 'Jog' || s === 'Home') return 'running'
    if (s === 'Idle') return this.job?.running ? 'running' : 'ready'
    return 'connected'
  }

  snapshot(): LaserSnapshot {
    return {
      connection: this.connection, status: this.status(), port: this.port, report: this.report, info: this.info,
      lastError: this.lastError, log: this.log.slice(-60), warnings: this.warnings, beam: this.beam, airRequested: this.air,
      job: this.jobSnapshot()
    }
  }

  private jobSnapshot(): JobSnapshot | null {
    const j = this.job
    if (!j) return null
    const now = j.endedAt ?? Date.now()
    const elapsedMs = Math.max(0, now - j.startedAt - j.pausedMs - (j.pausedAt !== null ? now - j.pausedAt : 0))
    // Borne basse des lignes exécutées : une ligne acquittée peut encore attendre dans le planificateur du contrôleur, dont la
    // capacité est connue. On n'emploie pas le nombre de blocs libres du rapport d'état : il arrive en retard sur les acquittements
    // et ferait reculer l'avancement. L'erreur est au plus la capacité du planificateur (quelques lignes).
    const cap = j.running ? (this.info?.plannerBlocks ?? 0) : 0
    const executed = j.ended === 'done' ? j.lines.length : Math.max(0, j.acked - cap)
    const est = estimateJob(j.cum, executed, elapsedMs / 1000, j.ended === 'done')
    return {
      total: j.lines.length, sent: j.next, acked: j.acked, running: j.running, paused: j.paused,
      startedAt: j.startedAt, elapsedMs, executed, fraction: est.fraction, estTotalS: est.estTotalS, estRemainingS: est.estRemainingS, pace: est.pace, ended: j.ended
    }
  }

  private changed(): void {
    this.emit('snapshot', this.snapshot())
  }
  private note(dir: '>' | '<' | '!', text: string): void {
    this.log.push({ t: Date.now(), dir, text })
    if (this.log.length > LOG_MAX) this.log.splice(0, this.log.length - LOG_MAX)
  }

  // ---------------------------------------------------------------- connexion
  listPorts(): Promise<PortInfo[]> {
    return this.serial.listPorts()
  }

  async connect(path: string, baud = 115200): Promise<void> {
    if (this.connection !== 'disconnected' && this.connection !== 'error') throw new LaserError('Une connexion est déjà ouverte.')
    const ports = await this.serial.listPorts()
    const port = ports.find((p) => p.path === path)
    if (!port) throw new LaserError(`Le port ${path} n'existe plus. Rebranchez le laser et actualisez la liste.`)
    this.reset()
    this.port = port
    this.connection = 'connecting'
    this.changed()
    let t: Transport
    try {
      t = this.serial.createTransport(path, baud)
      t.onData((c) => this.onData(c))
      t.onClose((e) => this.onTransportClosed(e))
      this.transport = t
      await t.open()
    } catch (e) {
      this.transport = null
      this.fail(`Impossible d'ouvrir ${path} : ${(e as Error).message}. Il est peut-être utilisé par un autre logiciel (LightBurn…).`)
      throw new LaserError(this.lastError!)
    }
    this.lastRx = Date.now()
    try {
      await this.handshake()
      await this.readInfo()
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      await this.teardown()
      this.fail(msg)
      throw new LaserError(msg)
    }
    this.connection = 'connected'
    this.startPolling()
    this.changed()
  }

  /** Attend une bannière ou un rapport d'état : preuve que l'appareil est bien un contrôleur GRBL. */
  private async handshake(): Promise<void> {
    const got = new Promise<'ok'>((res) => {
      this.statusWaiters.push(() => res('ok'))
      this.bannerWaiters.push(() => res('ok'))
    })
    for (let attempt = 0; attempt < 2; attempt++) {
      this.rawWrite(RT.status)
      const r = await Promise.race([got, new Promise<'timeout'>((res) => setTimeout(() => res('timeout'), this.o.handshakeTimeoutMs / 2))])
      if (r === 'ok') {
        // Un contrôleur qui vient de démarrer envoie sa bannière juste après : on la laisse passer avant de parler.
        if (!this.banner) await new Promise((res) => setTimeout(res, 300))
        return
      }
    }
    throw new LaserError("Aucune réponse de contrôleur GRBL sur ce port. Vérifiez que le laser est allumé, que le câble USB est branché et que c'est le bon port (ni un périphérique Bluetooth, ni un autre appareil).")
  }

  private async readInfo(): Promise<void> {
    const info: MachineInfo = { banner: this.banner, version: [], settings: {}, rxBuffer: null, plannerBlocks: null }
    this.warnings = []
    try {
      info.version = (await this.command('$I')).filter((l) => isFeedback(l))
      const o = parseOpt(info.version)
      info.rxBuffer = o.rx
      info.plannerBlocks = o.planner
    } catch (e) {
      this.warnings.push(`Version du firmware indisponible : ${(e as Error).message}`)
    }
    try {
      for (const l of await this.command('$$')) {
        const s = parseSetting(l)
        if (s) info.settings[s[0]] = s[1]
      }
    } catch (e) {
      this.warnings.push(`Réglages du contrôleur indisponibles : ${(e as Error).message}`)
    }
    if (info.settings['32'] === 0) this.warnings.push("Le mode laser ($32) est désactivé : le laser ne s'ajuste pas à la vitesse et peut sur-chauffer dans les virages. À corriger avant toute découpe.")
    this.info = info
  }

  async disconnect(): Promise<void> {
    if (this.job?.running) throw new LaserError('Un travail est en cours : arrêtez-le avant de déconnecter.')
    await this.teardown()
    this.connection = 'disconnected'
    this.report = null
    this.changed()
  }

  private async teardown(): Promise<void> {
    this.intentionalClose = true
    clearInterval(this.poll)
    this.poll = undefined
    this.failAll(new LaserError('Connexion fermée.'))
    const t = this.transport
    this.transport = null
    if (t) {
      try { await t.close() } catch { /* déjà fermé */ }
    }
    this.intentionalClose = false
  }

  private reset(): void {
    this.buf = ''
    this.report = null
    this.info = null
    this.lastError = null
    this.warnings = []
    this.banner = null
    this.inflight = []
    this.cmdQueue = []
    this.job = null
    this.prepared = null
    this.beam = null
    this.air = null
    this.bannerWaiters = []
    this.statusWaiters = []
  }

  private fail(msg: string): void {
    this.connection = 'error'
    this.lastError = msg
    this.note('!', msg)
    this.emit('event', { kind: 'error', message: msg })
    this.changed()
  }

  private onTransportClosed(err?: Error): void {
    if (this.intentionalClose || !this.transport) return
    this.lost(`Le port série s'est fermé${err ? ` (${err.message})` : ''}. Le laser a-t-il été débranché ou éteint ?`)
  }

  private lost(msg: string): void {
    clearInterval(this.poll)
    this.poll = undefined
    const t = this.transport
    this.transport = null
    if (t) void t.close().catch(() => undefined)
    const text = msg + (this.job?.running ? ' Le travail est interrompu ; vérifiez la machine avant toute reprise.' : '')
    this.abortJob(new LaserError(text), false)
    this.failAll(new LaserError(text))
    this.fail(text)
    this.emit('event', { kind: 'lost', message: text })
  }

  private startPolling(): void {
    clearInterval(this.poll)
    this.poll = setInterval(() => {
      if (Date.now() - this.lastRx > this.o.silenceTimeoutMs) return this.lost(`Plus aucune réponse du laser depuis ${Math.round(this.o.silenceTimeoutMs / 1000)} s : communication perdue.`)
      try { this.rawWrite(RT.status) } catch { this.lost('Écriture impossible sur le port série.') }
    }, this.o.statusIntervalMs)
  }

  // ---------------------------------------------------------------- réception
  private onData(chunk: string): void {
    this.lastRx = Date.now()
    this.buf += chunk
    let i: number
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).replace(/\r/g, '').trim()
      this.buf = this.buf.slice(i + 1)
      if (line) this.onLine(line)
    }
    if (this.buf.length > 4096) this.buf = ''
  }

  private onLine(line: string): void {
    const st = parseStatus(line)
    if (st) {
      if (!st.wco && this.report?.wco) st.wco = this.report.wco
      this.report = st
      for (const w of this.statusWaiters.splice(0)) w(st)
      this.afterStatus(st)
      this.changed()
      return
    }
    this.note('<', line)
    if (isBanner(line)) {
      this.banner = line
      for (const w of this.bannerWaiters.splice(0)) w()
      if (this.inflight.length || this.job?.running) this.onControllerReset()
      this.changed()
      return
    }
    const al = parseAlarm(line)
    if (al !== null) {
      const msg = `Alarme ${al} : ${alarmText(al)}`
      this.lastError = msg
      this.emit('event', { kind: 'alarm', message: msg })
      this.abortJob(new LaserError(msg), false)
      this.failAll(new LaserError(msg))
      this.changed()
      return
    }
    if (isOk(line)) return this.ack(null)
    const er = parseError(line)
    if (er !== null) return this.ack(new LaserError(`Erreur ${er} : ${errorText(er)}`))
    // Autres lignes (réglages, messages) : rattachées à la commande en cours.
    const head = this.inflight[0]
    if (head?.kind === 'cmd') head.lines.push(line)
  }

  private afterStatus(st: StatusReport): void {
    if (this.connection === 'connected' && st.state === 'Alarm' && !this.lastError?.startsWith('Alarme')) {
      this.lastError = 'La machine est en alarme (verrouillée). Elle doit être déverrouillée depuis son tableau de commande ou un autre logiciel avant toute découpe.'
    }
    const j = this.job
    if (j?.running && j.next >= j.lines.length && this.inflight.length === 0 && st.state === 'Idle') {
      LaserService.close(j, 'done')
      j.done()
      this.emit('event', { kind: 'job', message: 'Travail terminé.' })
    }
  }

  private ack(err: LaserError | null): void {
    const head = this.inflight.shift()
    if (!head) return // « ok » sans commande : ignoré
    clearTimeout(head.timer)
    if (err) {
      this.note('!', `${head.line} → ${err.message}`)
      head.reject(err)
      if (head.kind === 'job') this.abortJob(new LaserError(`${err.message} (ligne « ${head.line} »)`), true)
    } else {
      head.resolve(head.lines)
      if (head.kind === 'job' && this.job) this.job.acked++
    }
    this.pump()
    this.changed()
  }

  /** Le contrôleur a redémarré (bannière) alors que des commandes étaient en vol : elles ne seront jamais acquittées. */
  private onControllerReset(): void {
    const msg = 'Le contrôleur a redémarré : commandes et travail interrompus.'
    this.lastError = msg
    this.abortJob(new LaserError(msg), false)
    this.failAll(new LaserError(msg))
    this.emit('event', { kind: 'error', message: msg })
  }

  // ---------------------------------------------------------------- envoi
  private rawWrite(s: string): void {
    if (!this.transport) throw new LaserError('Non connecté.')
    this.transport.write(s)
  }

  /** Envoie une ligne et attend son acquittement. Les lignes sont traitées une par une. */
  command(line: string, trusted = false): Promise<string[]> {
    if (!this.transport) return Promise.reject(new LaserError('Non connecté.'))
    const l = line.trim()
    // `trusted` : ligne fabriquée ici à partir de nombres validés (déplacement `$J=`), jamais fournie par l'interface.
    const bad = trusted ? rejectLine(l.replace(/^\$J=/, '')) : l.startsWith('$') && !['$$', '$I', '$#', '$G'].includes(l) ? 'Commande « $ » non autorisée.' : l.startsWith('$') ? null : rejectLine(l)
    if (bad) return Promise.reject(new LaserError(bad))
    return new Promise((resolve, reject) => {
      this.cmdQueue.push({ line: l, resolve, reject })
      this.pump()
    })
  }

  private pump(): void {
    if (!this.transport) return
    // Commandes de contrôle : une à la fois, uniquement quand rien d'autre n'est en vol.
    if (!this.job?.running && this.inflight.length === 0 && this.cmdQueue.length) {
      const c = this.cmdQueue.shift()!
      const f: InFlight = { kind: 'cmd', line: c.line, bytes: c.line.length + 1, lines: [], resolve: c.resolve, reject: c.reject }
      f.timer = setTimeout(() => {
        const i = this.inflight.indexOf(f)
        if (i >= 0) this.inflight.splice(i, 1)
        f.reject(new LaserError(`Pas de réponse à « ${f.line} ».`))
        this.pump()
      }, this.o.commandTimeoutMs)
      this.inflight.push(f)
      this.write(f.line)
      return
    }
    // Travail : comptage de caractères.
    const j = this.job
    if (!j?.running || j.paused) return
    const rx = this.info?.rxBuffer ? this.info.rxBuffer - 1 : DEFAULT_RX
    while (j.next < j.lines.length) {
      const line = j.lines[j.next]
      const used = this.inflight.reduce((n, f) => n + f.bytes, 0)
      if (used + line.length + 1 > rx) break
      j.next++
      this.inflight.push({ kind: 'job', line, bytes: line.length + 1, lines: [], resolve: () => undefined, reject: () => undefined })
      this.write(line)
    }
  }

  private write(line: string): void {
    this.note('>', line)
    try {
      this.rawWrite(line + '\n')
    } catch {
      this.lost("Écriture impossible sur le port série.")
    }
  }

  private failAll(err: Error): void {
    for (const f of this.inflight.splice(0)) { clearTimeout(f.timer); f.reject(err) }
    for (const c of this.cmdQueue.splice(0)) c.reject(err)
  }

  // ---------------------------------------------------------------- commandes manuelles
  private requireReady(): void {
    if (this.job?.running) throw new LaserError('Un travail est en cours.')
    const s = this.status()
    if (s !== 'ready') throw new LaserError(s === 'disconnected' ? 'Le laser n\'est pas connecté.' : `La machine n'est pas prête (${s}).`)
  }
  private feedLimit(): number {
    const st = this.info?.settings ?? {}
    return Math.min(MANUAL.feedMax, st['110'] ?? MANUAL.feedMax, st['111'] ?? MANUAL.feedMax)
  }
  private checkFeed(feed: number): void {
    if (!Number.isFinite(feed) || feed < MANUAL.feedMin || feed > this.feedLimit()) throw new LaserError(`Vitesse hors limites (${MANUAL.feedMin} à ${this.feedLimit()} mm/min).`)
  }
  private static num(v: number): string {
    return String(Math.round(v * 1000) / 1000)
  }

  /** Déplacement relatif (GRBL « jog » : refusé par le contrôleur s'il dépasse ses limites logicielles). */
  async jog(dx: number, dy: number, feed: number): Promise<void> {
    if (![dx, dy].every(Number.isFinite) || Math.abs(dx) > MANUAL.jogMaxMm || Math.abs(dy) > MANUAL.jogMaxMm) throw new LaserError(`Déplacement hors limites (maximum ${MANUAL.jogMaxMm} mm par pas).`)
    if (dx === 0 && dy === 0) return
    this.checkFeed(feed)
    this.requireReady()
    await this.command(`$J=G21G91X${LaserService.num(dx)}Y${LaserService.num(dy)}F${Math.round(feed)}`, true)
  }

  /** Déplacement absolu en coordonnées de travail. */
  async goTo(x: number, y: number, feed: number): Promise<void> {
    const mx = this.info?.settings['130'] ?? 1000, my = this.info?.settings['131'] ?? 1000
    if (![x, y].every(Number.isFinite) || x < 0 || y < 0 || x > mx || y > my) throw new LaserError(`Destination hors de la zone de la machine (0 à ${mx} × 0 à ${my} mm).`)
    this.checkFeed(feed)
    this.requireReady()
    await this.command(`$J=G21G90X${LaserService.num(x)}Y${LaserService.num(y)}F${Math.round(feed)}`, true)
  }

  /** La position actuelle devient X0 Y0 des coordonnées de travail. */
  async setOrigin(): Promise<void> {
    this.requireReady()
    await this.command('G10 L20 P1 X0 Y0')
  }

  /**
   * Air assist : M8 (marche) / M9 (arrêt). Commande standard GRBL ; son effet sur le Falcon 2 n'est pas vérifié.
   * Le contrôleur indique l'état réel dans le champ `A:` du rapport d'état.
   */
  async setAir(on: boolean): Promise<void> {
    if (this.job?.running) throw new LaserError('Un travail est en cours.')
    await this.command(on ? 'M8' : 'M9')
    this.air = on
    this.changed()
  }

  /**
   * Tracé de repérage. Sans faisceau : la tête parcourt les points laser éteint. Avec faisceau : M4 (mode dynamique, la
   * puissance tombe à zéro à l'arrêt) à faible puissance et vitesse minimale imposée ; exige le mode laser ($32=1).
   * Une erreur ou un arrêt réinitialise le contrôleur, ce qui coupe le laser. Un faible marquage reste possible selon la matière.
   */
  async trace(strokes: Array<Array<[number, number]>>, feed: number, beamPercent: number | null): Promise<void> {
    const total = Array.isArray(strokes) ? strokes.reduce((n, p) => n + (Array.isArray(p) ? p.length : 1e9), 0) : 0
    if (!Array.isArray(strokes) || strokes.length === 0 || total < 2 || total > MANUAL.tracePointsMax) throw new LaserError(`Tracé invalide (2 à ${MANUAL.tracePointsMax} points au total).`)
    const mx = this.info?.settings['130'] ?? 1000, my = this.info?.settings['131'] ?? 1000
    for (const stroke of strokes) {
      if (stroke.length < 2) throw new LaserError('Tracé invalide (un tracé a au moins 2 points).')
      for (const p of stroke) {
        if (!Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite)) throw new LaserError('Tracé invalide.')
        if (p[0] < 0 || p[1] < 0 || p[0] > mx || p[1] > my) throw new LaserError(`Le tracé sort de la zone de la machine (0 à ${mx} × 0 à ${my} mm) : déplacez l'origine ou les pièces.`)
      }
    }
    this.checkFeed(feed)
    let power = 0
    if (beamPercent !== null) {
      if (!Number.isFinite(beamPercent) || beamPercent < 1 || beamPercent > MANUAL.beamMaxPercent) throw new LaserError(`Puissance du faisceau hors limites (1 à ${MANUAL.beamMaxPercent} %).`)
      if (feed < MANUAL.beamFeedMin) throw new LaserError(`Avec le faisceau allumé, la vitesse doit être d'au moins ${MANUAL.beamFeedMin} mm/min.`)
      const st = this.info?.settings
      if (st?.['32'] !== 1) throw new LaserError("Le mode laser (\$32) n'est pas activé sur le contrôleur : le faisceau ne peut pas être allumé en sécurité.")
      power = Math.max(1, Math.round(((st['30'] ?? 1000) * beamPercent) / 100))
    }
    const n = LaserService.num
    const lines = ['G21', 'G90']
    let first = true
    for (const stroke of strokes) {
      lines.push(`G0 X${n(stroke[0][0])} Y${n(stroke[0][1])}`)
      if (first && beamPercent !== null) lines.push(`M4 S${power}`)
      stroke.slice(1).forEach((p, i) => lines.push(`G1 X${n(p[0])} Y${n(p[1])}${first && i === 0 ? ` F${Math.round(feed)}` : ''}`))
      first = false
    }
    lines.push('M5')
    this.beam = beamPercent
    try {
      await this.startJob(lines)
    } finally {
      this.beam = null
      this.changed()
    }
  }

  // ---------------------------------------------------------------- travaux
  /** Termine un travail : fige l'horloge (la pause en cours est close) et note l'issue. */
  private static close(j: NonNullable<LaserService['job']>, end: JobEnd): void {
    const now = Date.now()
    if (j.pausedAt !== null) {
      j.pausedMs += now - j.pausedAt
      j.pausedAt = null
    }
    j.running = false
    j.endedAt = now
    j.ended = end
  }

  /** Nettoie et contrôle les lignes d'un programme : aucune ligne invalide (« $ », caractères temps réel, trop longue) n'est acceptée. */
  private cleanProgram(raw: string[]): string[] {
    const lines: string[] = []
    for (const r of raw) {
      const l = cleanLine(r)
      if (!l) continue
      const bad = rejectLine(l)
      if (bad) throw new LaserError(`${bad} (ligne « ${l.slice(0, 40)} »)`)
      lines.push(l)
    }
    if (!lines.length) throw new LaserError('Le travail est vide.')
    return lines
  }

  private checkStart(raw: string[]): string[] {
    if (this.status() !== 'ready') throw new LaserError(`La machine n'est pas prête (${this.status()}).`)
    if (this.job?.running) throw new LaserError('Un travail est déjà en cours.')
    return this.cleanProgram(raw)
  }

  private rapidSpeed(): number {
    const st = this.info?.settings ?? {}
    return Math.min(st['110'] ?? 6000, st['111'] ?? 6000)
  }

  private launch(lines: string[]): Promise<void> {
    this.lastError = null
    this.prepared = null
    const cum = lineSeconds(lines, this.rapidSpeed())
    return new Promise<void>((done, fail) => {
      this.job = {
        lines, next: 0, acked: 0, paused: false, running: true, done: () => { this.beam = null; done() }, fail: (e) => { this.beam = null; fail(e) },
        cum, startedAt: Date.now(), pausedAt: null, pausedMs: 0, endedAt: null, ended: null
      }
      this.emit('event', { kind: 'job', message: 'Travail démarré.' })
      this.pump()
      this.changed()
    })
  }

  /**
   * Envoie un programme G-code. Résout quand tout est exécuté (« ok » reçus et machine à l'arrêt).
   * Refusé si la machine n'est pas prête. Ne démarre jamais seul : appelé uniquement sur action de l'utilisateur.
   */
  startJob(raw: string[]): Promise<void> {
    let lines: string[]
    try {
      lines = this.checkStart(raw)
    } catch (e) {
      return Promise.reject(e)
    }
    return this.launch(lines)
  }

  /** Comme startJob, mais rend la main dès que le travail est lancé (la suite se lit dans l'instantané). Lève l'erreur tout de suite. */
  beginJob(raw: string[]): void {
    const lines = this.checkStart(raw)
    this.launch(lines).catch(() => undefined) // l'issue figure dans l'instantané (job.ended) et dans lastError
  }

  // ---------------------------------------------------------------- barrière de sécurité avant lancement
  /** Limites du programme d'après les réglages lus sur le contrôleur ; valeurs par défaut du Falcon 2 si non lus (signalé). */
  private programLimits(): { limits: ProgramLimits; warnings: string[] } {
    const st = this.info?.settings ?? {}
    const warnings: string[] = []
    let maxX = st['130'], maxY = st['131']
    if (maxX === undefined || maxY === undefined) {
      maxX = 400
      maxY = 415
      warnings.push('Course du contrôleur ($130/$131) non lue : valeurs par défaut du Falcon 2 (400 × 415 mm).')
    }
    let sMax = st['30']
    if (sMax === undefined) {
      sMax = 1000
      warnings.push('Puissance maximale ($30) non lue : 1000 supposé.')
    }
    return { limits: { maxX, maxY, sMax, feedMax: this.feedLimit() }, warnings }
  }

  /**
   * Valide un programme côté serveur et remet un jeton pour le lancer. C'est la barrière avant toute découpe :
   * machine prête, mode laser actif, commandes de la liste blanche, destinations dans la course, S et F bornés,
   * laser éteint à la fin. Ne démarre rien et ne contacte pas la machine.
   */
  prepareJob(raw: string[]): PreparedJob {
    const s = this.status()
    if (this.job?.running) throw new LaserError('Un travail est déjà en cours.')
    if (s !== 'ready') throw new LaserError(s === 'disconnected' ? "Le laser n'est pas connecté." : `La machine n'est pas prête (${STATUS_LABEL[s]}).`)
    const mode = this.info?.settings['32']
    if (mode === 0) throw new LaserError('Le mode laser du contrôleur ($32) est désactivé : la puissance ne serait pas coupée pendant les déplacements. Activez-le (depuis un logiciel de réglage), puis reconnectez.')
    const lines = this.cleanProgram(raw)
    const { limits, warnings } = this.programLimits()
    const rep = validateProgram(lines, limits)
    if (rep.errors.length) throw new LaserError(`Programme refusé par la barrière de sécurité : ${rep.errors.slice(0, 3).join(' ')}`)
    if (mode === undefined) warnings.push('Mode laser du contrôleur ($32) non lu : la découpe suppose qu\'il est activé.')
    const cum = lineSeconds(lines, this.rapidSpeed())
    const token = randomUUID()
    this.prepared = { token, lines, at: Date.now() }
    return { token, lines: lines.length, laserMoves: rep.laserMoves, estSeconds: cum.length ? cum[cum.length - 1] : 0, warnings, expiresInS: PREPARED_TTL_MS / 1000 }
  }

  /** Lance un programme validé. Jeton à usage unique ; la machine doit encore être prête. Appelé uniquement après confirmation de l'utilisateur. */
  startPrepared(token: string): void {
    const p = this.prepared
    if (!p || p.token !== token) throw new LaserError('Ce programme n\'a pas été validé (ou a déjà été lancé) : préparez-le de nouveau.')
    this.prepared = null
    if (Date.now() - p.at > PREPARED_TTL_MS) throw new LaserError('La validation a expiré (plus de 10 minutes) : préparez le programme de nouveau.')
    this.beginJob(p.lines)
  }

  pauseJob(): void {
    if (!this.job?.running) throw new LaserError('Aucun travail en cours.')
    this.hold()
  }
  resumeJob(): void {
    if (!this.job?.running) throw new LaserError('Aucun travail en cours.')
    if (!this.job.paused) throw new LaserError('Le travail n\'est pas en pause.')
    this.resume()
  }

  /** Pause : gel de l'avance (`!`). Comportement réel du Falcon 2 à vérifier sur la machine. */
  hold(): void {
    this.rawWrite(RT.hold)
    const j = this.job
    if (j?.running && !j.paused) {
      j.paused = true
      j.pausedAt = Date.now()
    }
    this.changed()
  }

  /** Reprise (`~`). */
  resume(): void {
    this.rawWrite(RT.resume)
    const j = this.job
    if (j?.running && j.paused) {
      j.paused = false
      if (j.pausedAt !== null) j.pausedMs += Date.now() - j.pausedAt
      j.pausedAt = null
    }
    this.pump()
    this.changed()
  }

  /**
   * Arrêt logiciel : gel puis réinitialisation du contrôleur. Ce n'est PAS un arrêt d'urgence.
   * Le contrôleur éteint le laser à la réinitialisation (à vérifier sur le Falcon 2).
   */
  async stop(): Promise<void> {
    const j = this.job
    this.beam = null
    this.prepared = null
    if (j) j.paused = true
    this.rawWrite(RT.hold)
    await new Promise((r) => setTimeout(r, 120))
    this.rawWrite(RT.reset)
    this.abortJob(new LaserError('Travail arrêté par l\'utilisateur.'), false, 'stopped')
    this.failAll(new LaserError('Arrêt demandé.'))
    this.changed()
  }

  private abortJob(err: LaserError, stopMachine: boolean, end: JobEnd = 'error'): void {
    const j = this.job
    if (!j?.running) return
    LaserService.close(j, end)
    j.paused = true
    j.fail(err)
    this.lastError = err.message
    this.emit('event', { kind: 'error', message: err.message })
    if (stopMachine) {
      try {
        this.rawWrite(RT.hold)
        setTimeout(() => { try { this.rawWrite(RT.reset) } catch { /* lié */ } }, 120)
      } catch { /* liaison perdue : déjà signalé */ }
    }
  }
}
