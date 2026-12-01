/**
 * TD5 — Exécuter pairClosest dans un worker thread, pour ne pas bloquer la boucle d'événements.
 */
import type { PairingPlayer } from './pairing.ts';

/**
 * Lance un worker sur ./pairing.worker.ts (new Worker(new URL('./pairing.worker.ts', import.meta.url), …)),
 * lui transmet `players` et résout avec les paires calculées.
 * Rejette si le worker plante (événement error, ou sortie sans résultat).
 */
export function pairClosestInWorker(players: PairingPlayer[]): Promise<[string, string][]> {
  throw new Error('TODO(TD5): implémenter pairClosestInWorker');
}
