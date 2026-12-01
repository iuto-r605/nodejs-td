/**
 * TD5 — Export du classement en CSV, en stream.
 */
import type { Readable } from 'node:stream';
import type { DatabaseSync } from 'node:sqlite';

/**
 * Renvoie un Readable qui produit « rank,name,elo » puis une ligne par joueur
 * (Elo décroissant puis nom croissant), en lisant la base ligne à ligne (stmt.iterate())
 * plutôt qu'avec .all().
 */
export function leaderboardCsvStream(db: DatabaseSync): Readable {
  throw new Error('TODO(TD5): implémenter leaderboardCsvStream');
}
