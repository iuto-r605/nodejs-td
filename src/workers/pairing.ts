/**
 * TD5 — Appariement glouton (volontairement en O(n²)).
 */

export interface PairingPlayer {
  id: string;
  elo: number;
}

/**
 * Parcourt les joueurs dans l'ordre du tableau (le premier est celui qui attend depuis le plus longtemps).
 * Chaque joueur pas encore apparié est apparié avec le joueur non apparié le plus proche en Elo
 * (en cas d'égalité : le premier dans le tableau). Avec un nombre impair, le dernier reste seul.
 * Renvoie la liste des paires [id1, id2] (id1 = le joueur le plus ancien de la paire).
 */
export function pairClosest(players: PairingPlayer[]): [string, string][] {
  throw new Error('TODO(TD5): implémenter pairClosest');
}
