/**
 * Protocole GRBL 1.1 : analyse des réponses du contrôleur (fonctions pures, sans entrée/sortie).
 * Source : documentation GRBL v1.1 (« Interface », « Commands », codes d'erreur et d'alarme).
 * ATTENTION : le firmware du Creality Falcon 2 est dérivé de GRBL mais n'a pas été vérifié sur la machine ;
 * toute réponse inattendue est conservée telle quelle plutôt qu'interprétée.
 */
import type { GrblState, StatusReport } from '../../shared/laser'

/** Octets de commande temps réel (traités immédiatement, hors file de lignes). */
export const RT = {
  status: '?',
  hold: '!',
  resume: '~',
  reset: '\x18'
} as const

export const MAX_LINE = 80

const STATES: GrblState[] = ['Idle', 'Run', 'Hold', 'Jog', 'Alarm', 'Door', 'Check', 'Home', 'Sleep']

const triple = (s: string): [number, number, number] | null => {
  const p = s.split(',').map(Number)
  return p.length >= 3 && p.slice(0, 3).every(Number.isFinite) ? [p[0], p[1], p[2]] : null
}

/** `<Idle|MPos:0.000,0.000,0.000|FS:0,0>` → rapport, ou null si ce n'en est pas un. */
export function parseStatus(line: string): StatusReport | null {
  const m = /^<([^>]*)>$/.exec(line.trim())
  if (!m) return null
  const [head, ...fields] = m[1].split('|')
  const [name, sub] = head.split(':')
  if (!STATES.includes(name as GrblState)) return null
  const r: StatusReport = { state: name as GrblState, sub: sub !== undefined && Number.isFinite(Number(sub)) ? Number(sub) : null, mpos: null, wpos: null, wco: null, feed: null, spindle: null, accessory: null, buffer: null, raw: line.trim() }
  for (const f of fields) {
    const i = f.indexOf(':')
    if (i < 0) continue
    const k = f.slice(0, i), v = f.slice(i + 1)
    if (k === 'MPos') r.mpos = triple(v)
    else if (k === 'WPos') r.wpos = triple(v)
    else if (k === 'WCO') r.wco = triple(v)
    else if (k === 'FS' || k === 'F') {
      const p = v.split(',').map(Number)
      r.feed = Number.isFinite(p[0]) ? p[0] : null
      r.spindle = p.length > 1 && Number.isFinite(p[1]) ? p[1] : null
    } else if (k === 'A') {
      r.accessory = v
    } else if (k === 'Bf') {
      const p = v.split(',').map(Number)
      if (p.length === 2 && p.every(Number.isFinite)) r.buffer = { planner: p[0], rx: p[1] }
    }
  }
  return r
}

/** `$110=6000.000` → [110, 6000]. */
export function parseSetting(line: string): [string, number] | null {
  const m = /^\$(\d+)=([-+]?\d*\.?\d+)/.exec(line.trim())
  return m ? [m[1], Number(m[2])] : null
}

export const isOk = (line: string): boolean => line.trim() === 'ok'
export const parseError = (line: string): number | null => {
  const m = /^error:(\d+)/i.exec(line.trim())
  return m ? Number(m[1]) : null
}
export const parseAlarm = (line: string): number | null => {
  const m = /^ALARM:(\d+)/i.exec(line.trim())
  return m ? Number(m[1]) : null
}
export const isBanner = (line: string): boolean => /^Grbl\s+\S+/i.test(line.trim())
/** Message d'information (`[MSG:…]`, `[VER:…]`, `[OPT:…]`, …). */
export const isFeedback = (line: string): boolean => /^\[.*\]$/.test(line.trim())

/** `[OPT:V,15,128]` → tampon de planification (blocs) et de réception (octets). */
export function parseOpt(lines: string[]): { planner: number | null; rx: number | null } {
  for (const l of lines) {
    const m = /^\[OPT:([^,\]]*),(\d+),(\d+)/.exec(l.trim())
    if (m) return { planner: Number(m[2]), rx: Number(m[3]) }
  }
  return { planner: null, rx: null }
}

const ERRORS: Record<number, string> = {
  1: "Lettre de commande G-code attendue mais absente.",
  2: "Valeur numérique invalide ou manquante.",
  3: "Commande « $ » non reconnue ou non prise en charge.",
  4: "Valeur négative reçue là où une valeur positive est attendue.",
  5: "Cycle de mise à zéro (homing) non activé dans les réglages.",
  6: "Durée d'impulsion de pas trop courte.",
  7: "Lecture de la mémoire (EEPROM) échouée : réglages restaurés par défaut.",
  8: "Commande « $ » impossible tant que la machine n'est pas à l'arrêt.",
  9: "G-code verrouillé pendant une alarme ou un déplacement manuel.",
  10: "Limites logicielles impossibles à activer sans mise à zéro.",
  11: "Ligne trop longue : elle n'a pas été exécutée.",
  12: "Valeur de réglage trop élevée pour la vitesse de pas maximale.",
  13: "Porte de sécurité ouverte.",
  14: "Ligne de démarrage ou d'information trop longue pour la mémoire.",
  15: "Course de déplacement manuel dépassant la machine : commande ignorée.",
  16: "Déplacement manuel mal formé ou contenant du G-code interdit.",
  17: "Le mode laser demande une sortie PWM.",
  20: "Commande G-code non prise en charge ou invalide.",
  21: "Plusieurs commandes G-code du même groupe dans une ligne.",
  22: "Vitesse d'avance (F) non définie.",
  23: "Une commande G-code exige une valeur entière.",
  24: "Deux commandes utilisent les axes XYZ dans la même ligne.",
  25: "Mot G-code répété dans la ligne.",
  26: "Une commande exige des mots d'axe XYZ, aucun n'a été trouvé.",
  27: "Numéro de ligne N hors de la plage valide.",
  28: "Valeur P ou L manquante pour une commande.",
  29: "Système de coordonnées de travail non pris en charge.",
  30: "G53 exige un déplacement G0 ou G1 actif.",
  31: "Mots d'axe inutilisés alors que G80 est actif.",
  32: "Arc sans mots d'axe dans le plan choisi.",
  33: "Cible de mouvement invalide.",
  34: "Erreur de calcul de la géométrie d'un arc (rayon).",
  35: "Arc sans décalage IJK dans le plan choisi.",
  36: "Mots G-code inutilisés restants dans la ligne.",
  37: "Décalage d'outil G43.1 impossible sur cet axe.",
  38: "Numéro d'outil trop grand."
}

const ALARMS: Record<number, string> = {
  1: "Fin de course déclenchée (limite physique atteinte).",
  2: "Alarme de limite logicielle : le déplacement dépasse la course de la machine.",
  3: "Réinitialisation pendant un mouvement : la position de la machine peut être perdue.",
  4: "Échec de palpage (état initial inattendu).",
  5: "Échec de palpage (aucun contact).",
  6: "Échec de mise à zéro (réinitialisation pendant le cycle).",
  7: "Échec de mise à zéro (porte de sécurité).",
  8: "Échec de mise à zéro (dégagement impossible).",
  9: "Échec de mise à zéro (fin de course introuvable)."
}

export const errorText = (n: number): string => ERRORS[n] ?? `Erreur inconnue du contrôleur (code ${n}).`
export const alarmText = (n: number): string => ALARMS[n] ?? `Alarme inconnue du contrôleur (code ${n}).`

/**
 * Vérifie qu'une ligne peut être envoyée comme G-code : jamais de commande « $ » (réglages), ni de caractère
 * temps réel, ni de ligne trop longue. Renvoie le message d'erreur, ou null si la ligne est acceptable.
 */
export function rejectLine(line: string): string | null {
  if (line.length > MAX_LINE) return `Ligne de ${line.length} caractères : le contrôleur n'en accepte que ${MAX_LINE}.`
  if (/[\x00-\x08\x0b-\x1f\x7f-￿]/.test(line)) return 'Caractère non autorisé dans la ligne.'
  if (/[?!~]/.test(line.replace(/\([^)]*\)/g, '').replace(/;.*$/, ''))) return 'Caractère réservé (temps réel) dans la ligne.'
  if (/^\s*\$/.test(line)) return 'Les commandes « $ » (réglages du contrôleur) ne peuvent pas être envoyées depuis un travail.'
  return null
}

/** Nettoie une ligne de G-code (commentaires, espaces) ; une ligne vide ne doit pas être envoyée. */
export function cleanLine(line: string): string {
  return line.replace(/\([^)]*\)/g, '').replace(/;.*$/, '').trim()
}
