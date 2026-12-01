/**
 * TD1 — Rejouer un historique de matchs.
 */
import type { LeaderboardEntry, MatchInput } from './domain/types.ts';

/** Le fichier contient un match invalide. `index` = position (à partir de 0) du premier match invalide. */
export class InvalidMatchFileError extends Error {
  index: number;
  constructor(message: string, index: number) {
    super(message);
    this.name = 'InvalidMatchFileError';
    this.index = index;
  }
}

/**
 * Lit un fichier JSON contenant un tableau de matchs (avec `fs/promises`).
 * - fichier absent → l'erreur de lecture est propagée ;
 * - contenu qui n'est pas un tableau, ou match invalide → InvalidMatchFileError.
 * Un match est valide si playerA et playerB sont des chaînes non vides et différentes,
 * scoreA ∈ {0, 0.5, 1} et playedAt (facultatif) est une chaîne.
 */
export async function loadMatches(path: string): Promise<MatchInput[]> {
  throw new Error('TODO(TD1): implémenter loadMatches');
}

/**
 * Rejoue les matchs dans l'ordre et renvoie le classement final :
 * Elo décroissant puis nom croissant, rang à partir de 1, id = nom du joueur.
 */
export function replay(matches: MatchInput[], initialElo = 1200, k = 32): LeaderboardEntry[] {
  throw new Error('TODO(TD1): implémenter replay');
}
