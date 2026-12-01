/**
 * TD3 — Enregistrement des matchs.
 */
import type { DatabaseSync } from 'node:sqlite';
import type { MatchRecord, Score } from '../domain/types.ts';

export interface RecordMatchInput {
  playerAId: string;
  playerBId: string;
  scoreA: Score;
  /** Date ISO 8601 ; par défaut : maintenant. */
  playedAt?: string;
}

export class SqliteMatchRepository {
  readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  /**
   * Enregistre un match ET met à jour l'Elo des deux joueurs, en UNE transaction :
   * lecture des 2 Elo, computeElo, insertion du match, mise à jour des 2 joueurs.
   * Tout ou rien : si une étape échoue, la base doit rester inchangée.
   * Joueur inconnu → NotFoundError ; playerAId = playerBId → ValidationError.
   */
  async recordMatch(input: RecordMatchInput): Promise<MatchRecord> {
    throw new Error('TODO(TD3): implémenter SqliteMatchRepository.recordMatch');
  }

  /** Matchs d'un joueur (en A ou en B), du plus récent au plus ancien. */
  async listByPlayer(playerId: string): Promise<MatchRecord[]> {
    throw new Error('TODO(TD3): implémenter SqliteMatchRepository.listByPlayer');
  }
}
