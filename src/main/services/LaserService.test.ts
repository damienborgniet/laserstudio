import { afterEach, describe, expect, it } from 'vitest'
import type { PortInfo } from '../../shared/laser'
import { EmulatorTransport, type EmulatorOptions } from '../dev/GrblEmulator'
import { LaserService } from './LaserService'
import type { SerialLike, Transport } from './transport'

const PORT: PortInfo = { path: 'TEST', label: 'Émulateur de test', manufacturer: null, vendorId: null, productId: null, simulated: true }
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const until = async (fn: () => boolean, ms = 3000): Promise<void> => {
  const t = Date.now()
  while (!fn()) {
    if (Date.now() - t > ms) throw new Error('délai dépassé')
    await sleep(5)
  }
}

/** Enveloppe qui mesure le nombre d'octets envoyés mais pas encore acquittés (doit rester sous le tampon). */
class Metered implements Transport {
  outstanding: number[] = []
  max = 0
  constructor(readonly inner: EmulatorTransport) {}
  open = (): Promise<void> => this.inner.open()
  close = (): Promise<void> => this.inner.close()
  onClose = (cb: (e?: Error) => void): void => this.inner.onClose(cb)
  onData(cb: (c: string) => void): void {
    this.inner.onData((c) => {
      for (const m of c.matchAll(/^(ok|error:\d+)\r?$/gm)) void m, this.outstanding.shift()
      cb(c)
    })
  }
  write(d: string): void {
    for (const l of d.split('\n').slice(0, -1)) this.outstanding.push(l.length + 1)
    this.max = Math.max(this.max, this.outstanding.reduce((a, b) => a + b, 0))
    this.inner.write(d)
  }
}

let svc: LaserService | null = null
afterEach(async () => {
  try { await svc?.disconnect() } catch { /* travail en cours */ }
  svc = null
})

function setup(opts: EmulatorOptions = {}, lopts = {}): { em: EmulatorTransport; metered: Metered; svc: LaserService } {
  const em = new EmulatorTransport({ blockMs: 3, ...opts })
  const metered = new Metered(em)
  const serial: SerialLike = { listPorts: async () => [PORT], createTransport: () => metered }
  svc = new LaserService(serial, { statusIntervalMs: 15, silenceTimeoutMs: 400, handshakeTimeoutMs: 400, commandTimeoutMs: 800, ...lopts })
  return { em, metered, svc }
}
const moves = (n: number): string[] => Array.from({ length: n }, (_, i) => `G1 X${(i % 100) + 1} Y${((i * 3) % 100) + 1} F1000 S500`)

describe('connexion', () => {
  it('se connecte, lit version, tampon et réglages', async () => {
    const { svc: s } = setup()
    await s.connect('TEST')
    await until(() => s.status() === 'ready')
    const snap = s.snapshot()
    expect(snap.connection).toBe('connected')
    expect(snap.info?.version.join(' ')).toContain('VER:')
    expect(snap.info?.rxBuffer).toBe(128)
    expect(snap.info?.settings['130']).toBe(400)
    expect(snap.info?.settings['32']).toBe(1)
    expect(snap.warnings).toEqual([])
    expect(snap.report?.state).toBe('Idle')
  })

  it('un port qui ne répond pas n’est pas pris pour un laser', async () => {
    const { svc: s } = setup({ silent: true })
    await expect(s.connect('TEST')).rejects.toThrow(/Aucune réponse de contrôleur/)
    expect(s.status()).toBe('error')
    expect(s.snapshot().lastError).toMatch(/Aucune réponse/)
  })

  it('refuse un port disparu', async () => {
    const { svc: s } = setup()
    await expect(s.connect('COM99')).rejects.toThrow(/n'existe plus/)
  })

  it('se déconnecte proprement et peut se reconnecter', async () => {
    const { svc: s } = setup()
    await s.connect('TEST')
    await s.disconnect()
    expect(s.status()).toBe('disconnected')
  })
})

describe('travaux', () => {
  it('envoie par comptage de caractères sans jamais dépasser le tampon, dans l’ordre', async () => {
    const { svc: s, em, metered } = setup()
    await s.connect('TEST')
    await until(() => s.status() === 'ready')
    const lines = moves(60)
    await s.startJob(lines)
    expect(em.received.filter((l) => l.startsWith('G1'))).toEqual(lines)
    expect(metered.max).toBeLessThanOrEqual(127)
    expect(s.snapshot().job?.acked).toBe(60)
    await until(() => s.status() === 'ready')
  })

  it('refuse les lignes invalides avant d’en envoyer une seule', async () => {
    const { svc: s, em } = setup()
    await s.connect('TEST')
    await until(() => s.status() === 'ready')
    const before = em.received.length
    await expect(s.startJob(['G1 X1', '$100=5'])).rejects.toThrow(/« \$ »/)
    await expect(s.startJob(['G1 X1 !'])).rejects.toThrow(/réservé/)
    await expect(s.startJob(['G1 X' + '1'.repeat(100)])).rejects.toThrow(/80/)
    await expect(s.startJob(['; rien'])).rejects.toThrow(/vide/)
    expect(em.received.length).toBe(before)
  })

  it('refuse de démarrer si la machine n’est pas prête', async () => {
    const { svc: s } = setup()
    await expect(s.startJob(['G1 X1'])).rejects.toThrow(/pas prête/)
  })

  it('une erreur du contrôleur arrête le travail et la machine', async () => {
    const { svc: s, em } = setup({ failOn: { pattern: /X13\b/, code: 20 } })
    await s.connect('TEST')
    await until(() => s.status() === 'ready')
    const lines = [...moves(12), 'G1 X13 Y5', ...moves(200)]
    await expect(s.startJob(lines)).rejects.toThrow(/Erreur 20.*non prise en charge/)
    await sleep(300)
    expect(em.received.length).toBeLessThan(lines.length / 2)
    expect(s.snapshot().job?.running).toBe(false)
    await until(() => s.status() === 'ready')
  })

  it('pause : plus aucune ligne n’est envoyée ; reprise : le travail finit', async () => {
    const { svc: s, em } = setup({ blockMs: 15 })
    await s.connect('TEST')
    await until(() => s.status() === 'ready')
    const done = s.startJob(moves(40))
    await until(() => s.snapshot().job!.sent > 5)
    s.hold()
    await until(() => s.status() === 'paused')
    await sleep(100)
    const n = em.received.length
    await sleep(250)
    expect(em.received.length).toBe(n)
    expect(s.snapshot().job?.paused).toBe(true)
    s.resume()
    await done
    expect(em.received.filter((l) => l.startsWith('G1')).length).toBe(40)
  })

  it('arrêt : travail annulé, contrôleur réinitialisé, machine de nouveau prête', async () => {
    const { svc: s, em } = setup({ blockMs: 20 })
    await s.connect('TEST')
    await until(() => s.status() === 'ready')
    const done = s.startJob(moves(100))
    const settled = done.catch((e: Error) => e.message)
    await until(() => s.snapshot().job!.sent > 5)
    await s.stop()
    expect(await settled).toMatch(/arrêté/)
    await until(() => s.status() === 'ready')
    expect(em.received.filter((l) => l.startsWith('G1')).length).toBeLessThan(100)
  })

  it('refuse de se déconnecter pendant un travail', async () => {
    const { svc: s } = setup({ blockMs: 20 })
    await s.connect('TEST')
    await until(() => s.status() === 'ready')
    const done = s.startJob(moves(60)).catch(() => undefined)
    await until(() => s.snapshot().job!.sent > 2)
    await expect(s.disconnect()).rejects.toThrow(/travail est en cours/)
    await s.stop()
    await done
  })
})

describe('pertes de liaison', () => {
  it('câble débranché pendant un travail : erreur claire, aucune reprise automatique', async () => {
    const { svc: s, em } = setup({ blockMs: 20 })
    await s.connect('TEST')
    await until(() => s.status() === 'ready')
    const settled = s.startJob(moves(100)).catch((e: Error) => e.message)
    await until(() => s.snapshot().job!.sent > 3)
    em.unplug()
    expect(await settled).toMatch(/interrompu|fermé/)
    expect(s.status()).toBe('error')
    expect(s.snapshot().lastError).toMatch(/débranché|fermé/)
    await expect(s.startJob(['G1 X1'])).rejects.toThrow()
  })

  it('silence prolongé : communication déclarée perdue', async () => {
    const { svc: s, em } = setup()
    await s.connect('TEST')
    await until(() => s.status() === 'ready')
    em.mute()
    await until(() => s.status() === 'error')
    expect(s.snapshot().lastError).toMatch(/communication perdue/)
  })

  it('une alarme est signalée en clair', async () => {
    const { svc: s, em } = setup({ blockMs: 40 })
    await s.connect('TEST')
    await until(() => s.status() === 'ready')
    const settled = s.startJob(moves(30)).catch((e: Error) => e.message)
    await until(() => s.snapshot().job!.sent > 3)
    em.write('\x18') // réinitialisation en plein mouvement : ALARM:3 comme sur un vrai GRBL
    expect(await settled).toMatch(/Alarme 3/)
    await until(() => s.status() === 'error')
    expect(s.snapshot().lastError).toMatch(/Alarme 3.*mouvement/)
  })
})

const ready = async (s: LaserService): Promise<void> => {
  await s.connect('TEST')
  await until(() => s.status() === 'ready')
}

describe('commandes manuelles', () => {
  it('déplace en relatif et en absolu, et définit l’origine', async () => {
    const { svc: s } = setup()
    await ready(s)
    await s.jog(10, 20, 3000)
    await until(() => s.status() === 'ready' && s.snapshot().report!.mpos![0] === 10)
    expect(s.snapshot().report!.mpos).toEqual([10, 20, 0])
    await s.setOrigin()
    await s.goTo(5, 5, 3000)
    await until(() => s.status() === 'ready' && s.snapshot().report!.mpos![0] === 15)
    expect(s.snapshot().report!.mpos).toEqual([15, 25, 0])
    await until(() => s.snapshot().report!.wco?.[0] === 10)
    expect(s.snapshot().report!.wco).toEqual([10, 20, 0])
  })

  it('refuse les valeurs hors limites et laisse le contrôleur refuser les dépassements', async () => {
    const { svc: s, em } = setup()
    await ready(s)
    const before = em.received.length
    await expect(s.jog(500, 0, 3000)).rejects.toThrow(/hors limites/)
    await expect(s.jog(5, 0, 99999)).rejects.toThrow(/Vitesse/)
    await expect(s.jog(NaN, 0, 3000)).rejects.toThrow()
    await expect(s.goTo(401, 0, 3000)).rejects.toThrow(/hors de la zone/)
    expect(em.received.length).toBe(before)
    await expect(s.jog(-10, 0, 3000)).rejects.toThrow(/Erreur 15/)
  })

  it('refuse tout mouvement si le laser n’est pas connecté', async () => {
    const { svc: s } = setup()
    await expect(s.jog(1, 0, 3000)).rejects.toThrow(/pas connecté/)
  })

  it('air assist : M8 / M9 et état réel lu dans le rapport', async () => {
    const { svc: s } = setup()
    await ready(s)
    await s.setAir(true)
    await until(() => s.snapshot().report?.accessory?.includes('F') === true)
    expect(s.snapshot().airRequested).toBe(true)
    await s.setAir(false)
    await until(() => !s.snapshot().report?.accessory)
    expect(s.snapshot().airRequested).toBe(false)
  })
})

describe('tracé de repérage', () => {
  const square: Array<[number, number]> = [[10, 10], [60, 10], [60, 50], [10, 50], [10, 10]]

  it('à blanc : aucun ordre d’allumer le laser', async () => {
    const { svc: s, em } = setup()
    await ready(s)
    await s.trace([square, [[20, 20], [30, 30]]], 3000, null)
    const sent = em.received.join('\n')
    expect(sent).not.toMatch(/M[34]\b/)
    expect(sent).toMatch(/G0 X10 Y10/)
    expect(em.received.filter((l) => l.startsWith('G1')).length).toBe(5)
    expect(em.received).toContain('G0 X20 Y20')
  })

  it('avec faisceau : M4 à faible puissance, M5 à la fin, jamais M3', async () => {
    const { svc: s, em } = setup()
    await ready(s)
    await s.trace([square], 3000, 2)
    expect(em.received).toContain('M4 S20')
    expect(em.received[em.received.length - 1]).toBe('M5')
    expect(em.received.join(' ')).not.toMatch(/M3/)
    expect(em.received.indexOf('M4 S20')).toBeGreaterThan(em.received.indexOf('G0 X10 Y10'))
    expect(s.snapshot().beam).toBeNull()
  })

  it('refuse faisceau trop puissant, trop lent, tracé hors zone ou invalide', async () => {
    const { svc: s, em } = setup()
    await ready(s)
    const before = em.received.length
    await expect(s.trace([square], 3000, 6)).rejects.toThrow(/Puissance/)
    await expect(s.trace([square], 3000, 0)).rejects.toThrow(/Puissance/)
    await expect(s.trace([square], 10, null)).rejects.toThrow(/Vitesse/)
    await expect(s.trace([square], 500, 1)).rejects.toThrow(/au moins/)
    await expect(s.trace([square], 1000, 1)).rejects.toThrow(/au moins/)
    await expect(s.trace([[[0, 0], [999, 0]]], 3000, null)).rejects.toThrow(/sort de la zone/)
    await expect(s.trace([[[0, 0]]], 3000, null)).rejects.toThrow(/invalide/)
    expect(em.received.length).toBe(before)
  })

  it('sans mode laser, le faisceau est refusé', async () => {
    const { svc: s, em } = setup({ settings: { 32: 0 } })
    await ready(s)
    const before = em.received.length
    await expect(s.trace([square], 3000, 1)).rejects.toThrow(/mode laser/)
    expect(em.received.length).toBe(before)
  })

  it('arrêt pendant un tracé avec faisceau : réinitialisation du contrôleur, faisceau annulé', async () => {
    const { svc: s, em } = setup({ blockMs: 40 })
    await ready(s)
    const settled = s.trace([square], 3000, 1).catch((e: Error) => e.message)
    await until(() => s.snapshot().report?.mpos?.[0] === 60)
    expect(s.snapshot().beam).toBe(1)
    await s.stop()
    expect(await settled).toMatch(/arrêté/)
    expect(s.snapshot().beam).toBeNull()
    await until(() => s.status() === 'ready')
    await sleep(150)
    expect(s.snapshot().report!.mpos).not.toEqual([10, 10, 0])
  })
})
