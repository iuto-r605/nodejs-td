/**
 * TD4 — Ready check : N participants ont `timeoutMs` ms pour tous accepter.
 * (Repris tel quel dans le moteur de matchmaking d'Arena.)
 */
import type { EventEmitter } from 'node:events';

export type ReadyCheckResult =
  | { status: 'ready' }
  | { status: 'failed'; declined: string[]; timedOut: string[] }
  | { status: 'cancelled' };

export interface ReadyCheck extends EventEmitter {
  accept(id: string): void;
  decline(id: string): void;
  cancel(): void;
  /** Résolue (jamais rejetée) avec le résultat final. */
  readonly result: Promise<ReadyCheckResult>;
}

/**
 * Règles :
 * - tous les participants acceptent → événement `ready` ({ status: 'ready' }) ;
 * - un refus → échec immédiat : événement `failed` ({ status: 'failed', declined: [id], timedOut: [] }) ;
 * - délai écoulé → `failed` avec timedOut = ceux qui n'ont pas accepté (dans l'ordre de `participants`) ;
 * - cancel() → résultat { status: 'cancelled' } ;
 * - l'événement final est émis UNE SEULE fois (payload = le résultat), `result` est résolue avec la même valeur ;
 * - après la fin, tout appel est ignoré ; un id inconnu est ignoré ;
 * - le timer est supprimé dès que le ready check est terminé.
 */
export function createReadyCheck(participants: string[], timeoutMs: number): ReadyCheck {
  throw new Error('TODO(TD4): implémenter createReadyCheck');
}
