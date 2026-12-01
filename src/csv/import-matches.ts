/**
 * TD5 — Import d'un historique CSV dans la base, en stream.
 */
import type { DatabaseSync } from 'node:sqlite';

export interface ImportResult {
  /** Nombre de matchs importés. */
  imported: number;
  /** Nombre de lignes invalides ignorées. */
  invalid: number;
  /** Nombre de joueurs créés pendant l'import. */
  players: number;
}

/**
 * Lit `filePath` en stream (pipeline : fichier → parseur → écriture en base) :
 * - crée les joueurs inconnus (Elo 1200) ;
 * - recalcule l'Elo au fil de l'eau avec computeElo (même résultat que replay() du TD1) ;
 * - insère les matchs PAR LOTS de `batchSize` (défaut 1000), chaque lot dans une transaction ;
 * - à la fin, l'Elo de chaque joueur en base est à jour.
 * Le fichier n'est jamais chargé entièrement en mémoire.
 */
export async function importMatchesCsv(
  filePath: string,
  db: DatabaseSync,
  opts: { batchSize?: number } = {},
): Promise<ImportResult> {
  throw new Error('TODO(TD5): implémenter importMatchesCsv');
}
