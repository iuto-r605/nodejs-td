/**
 * TD1 — Calcul Elo (fonctions pures).
 *
 * Rappel : le score attendu de A face à B vaut 1 / (1 + 10^((rB − rA) / 400)),
 * et le nouvel Elo = Elo + K × (score obtenu − score attendu).
 */
import type { Score } from './domain/types.ts';

/** Probabilité (entre 0 et 1) que A batte B. */
export function expectedScore(ratingA: number, ratingB: number): number {
  throw new Error('TODO(TD1): implémenter expectedScore');
}

/**
 * Nouveaux Elo de A et B après un match.
 * - `scoreA` : 1 si A gagne, 0.5 pour un nul, 0 si A perd ;
 * - `k` : facteur K (32 par défaut) ;
 * - résultats arrondis à l'entier, et ce que gagne A, B doit le perdre (somme conservée à ±1 près).
 */
export function computeElo(ratingA: number, ratingB: number, scoreA: Score, k = 32): { a: number; b: number } {
  throw new Error('TODO(TD1): implémenter computeElo');
}
