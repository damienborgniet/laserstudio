/** Types partagés de la communication avec le laser (phase 6). */

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error'

/** États annoncés par le contrôleur dans ses rapports `<État|…>`. */
export type GrblState = 'Idle' | 'Run' | 'Hold' | 'Jog' | 'Alarm' | 'Door' | 'Check' | 'Home' | 'Sleep'

/** État affiché à l'utilisateur (cahier des charges, §6.2). */
export type MachineStatus = 'disconnected' | 'connected' | 'ready' | 'running' | 'paused' | 'error'

export const STATUS_LABEL: Record<MachineStatus, string> = {
  disconnected: 'Déconnectée',
  connected: 'Connectée',
  ready: 'Prête',
  running: 'En cours de découpe',
  paused: 'En pause',
  error: 'En erreur'
}

export interface StatusReport {
  state: GrblState
  /** Sous-état numérique éventuel (`Hold:0`, `Door:1`). */
  sub: number | null
  mpos: [number, number, number] | null
  wpos: [number, number, number] | null
  wco: [number, number, number] | null
  feed: number | null
  spindle: number | null
  /** Accessoires actifs annoncés par le contrôleur (`A:`) : S/C = broche, F = arrosage « flood », M = « mist ». */
  accessory: string | null
  /** Blocs libres du planificateur et octets libres du tampon de réception. */
  buffer: { planner: number; rx: number } | null
  raw: string
}

export interface PortInfo {
  path: string
  label: string
  manufacturer: string | null
  vendorId: string | null
  productId: string | null
  /** Port d'un émulateur de test : jamais une vraie machine. */
  simulated: boolean
}

export interface MachineInfo {
  /** Ligne de bienvenue du contrôleur, telle que reçue. */
  banner: string | null
  /** Réponse à `$I`, telle que reçue (version, options, compilation). */
  version: string[]
  /** Réglages `$n=valeur`, tels que reçus. */
  settings: Record<string, number>
  rxBuffer: number | null
  plannerBlocks: number | null
}

export interface LaserEvent {
  kind: 'state' | 'status' | 'info' | 'log' | 'error' | 'alarm' | 'lost' | 'job'
  /** Message destiné à l'utilisateur (français). */
  message?: string
}

/** Issue d'un travail terminé : fini normalement, arrêté par l'utilisateur, ou interrompu par une erreur ou une perte de liaison. */
export type JobEnd = 'done' | 'stopped' | 'error'

export interface JobSnapshot {
  total: number
  sent: number
  acked: number
  running: boolean
  paused: boolean
  /** Début du travail (ms, horloge du système). */
  startedAt: number
  /** MESURE : temps de travail écoulé, hors pauses (ms). */
  elapsedMs: number
  /** Lignes exécutées par la machine : ESTIMATION par borne basse (acquittées, moins la capacité du planificateur du contrôleur). */
  executed: number
  /** ESTIMATION : part exécutée, de 0 à 1. */
  fraction: number
  /** ESTIMATION : durée prévue d'après le parcours (longueur / vitesse, sans accélérations). */
  estTotalS: number
  /** ESTIMATION : temps restant (s), corrigé du rythme observé quand le travail est assez avancé. */
  estRemainingS: number | null
  /** Rythme observé (temps réel / prévu), ou null tant qu'il n'est pas fiable. */
  pace: number | null
  ended: JobEnd | null
}

/** Résultat de la validation d'un programme par le serveur : le jeton permet de le lancer, une fois et pour peu de temps. */
export interface PreparedJob {
  token: string
  lines: number
  laserMoves: number
  /** Durée prévue (s) d'après le parcours : estimation. */
  estSeconds: number
  warnings: string[]
  expiresInS: number
}

export interface LaserSnapshot {
  connection: ConnectionState
  status: MachineStatus
  port: PortInfo | null
  report: StatusReport | null
  info: MachineInfo | null
  /** Dernière erreur ou alarme lisible. */
  lastError: string | null
  /** Journal des échanges (réception `<`, émission `>`), borné. */
  log: Array<{ t: number; dir: '>' | '<' | '!'; text: string }>
  job: JobSnapshot | null
  /** Puissance (en %) du faisceau visible pendant un tracé en cours, ou null. C'est la demande de l'application, pas une mesure. */
  beam: number | null
  /** Dernier état demandé pour l'air assist (M8/M9), ou null si jamais demandé. Pas une mesure : voir `report.accessory`. */
  airRequested: boolean | null
  /** Pour l'écran : avertissements sur la machine détectée (course, mode laser…). */
  warnings: string[]
}

/** Limites des commandes manuelles, appliquées côté serveur (le renderer ne fait que les afficher). */
export const MANUAL = {
  jogMaxMm: 100,
  feedMin: 50,
  feedMax: 6000,
  /** Puissance maximale du faisceau visible, en % de $30. */
  beamMaxPercent: 5,
  /** Vitesse minimale d'un tracé avec faisceau : plus lent, le faisceau risque de marquer la matière. */
  beamFeedMin: 1500,
  /** Nombre maximal de points d'un tracé. */
  tracePointsMax: 20000
} as const

export interface LaserApi {
  /** Déplacement relatif en mm (X vers la droite, Y vers l'arrière), machine prête uniquement. */
  jog(dx: number, dy: number, feed: number): Promise<void>
  /** Déplacement absolu en coordonnées de travail (origine, coin opposé…), machine prête uniquement. */
  goTo(x: number, y: number, feed: number): Promise<void>
  /** Définit la position actuelle comme origine de travail (X0 Y0). */
  setOrigin(): Promise<void>
  /**
   * Parcourt des tracés (listes de points en coordonnées de travail, mm) à vitesse constante ; entre deux tracés, la tête
   * se déplace en rapide (G0), laser éteint. Avec `beamPercent`, le laser est allumé à cette
   * faible puissance en mode dynamique (M4 : il s'éteint à l'arrêt) pour voir où il passe ; sans, le tracé se fait à blanc.
   */
  trace(strokes: Array<Array<[number, number]>>, feed: number, beamPercent: number | null): Promise<void>
  /** Air assist : M8 / M9 (non vérifié sur le Falcon 2). */
  setAir(on: boolean): Promise<void>
  /**
   * Fait valider un programme G-code par le serveur (liste blanche de commandes, course et puissance du contrôleur lus sur
   * la machine, mode laser). Refuse si la machine n'est pas prête. Ne démarre rien.
   */
  prepareJob(lines: string[]): Promise<PreparedJob>
  /** Lance un programme validé par prepareJob (jeton à usage unique, valable quelques minutes). À n'appeler qu'après confirmation de l'utilisateur. */
  startPrepared(token: string): Promise<void>
  /** Pause du travail en cours (gel de l'avance). */
  pause(): Promise<void>
  /** Reprise du travail en pause. */
  resume(): Promise<void>
  /** Arrêt logiciel (gel + réinitialisation). Ce n'est PAS un arrêt d'urgence. */
  stop(): Promise<void>
  listPorts(): Promise<PortInfo[]>
  connect(path: string, baud?: number): Promise<void>
  disconnect(): Promise<void>
  snapshot(): Promise<LaserSnapshot>
  /** Reçoit chaque changement d'état (renvoie la fonction de désabonnement). */
  onSnapshot(cb: (s: LaserSnapshot) => void): () => void
}
