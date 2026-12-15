/**
 * Contrat d'un fournisseur de synchronisation distant (SFTP, FTPS…). NON IMPLÉMENTÉ à ce stade :
 * il fixe seulement ce que le stockage local garantit déjà (uuid, révision, date UTC, empreinte, suppressions).
 *
 * Règle de fusion prévue : pour un même uuid, la révision la plus haute gagne ; en cas de révision égale mais
 * d'empreinte différente (modification simultanée), la version la plus ancienne est conservée en copie
 * « (conflit) » au lieu d'être écrasée. Les identifiants de connexion seront chiffrés avec safeStorage d'Electron.
 */
import type { SyncEntry } from './projects'

export interface SyncProvider {
  /** Entrées présentes sur le serveur. */
  list(): Promise<SyncEntry[]>
  /** Contenu JSON d'une entrée (projet complet ou modèle). */
  get(kind: SyncEntry['kind'], uuid: string): Promise<string>
  put(entry: SyncEntry, content: string): Promise<void>
  /** Pose une pierre tombale : la suppression se propage aux autres postes. */
  remove(entry: SyncEntry): Promise<void>
}
