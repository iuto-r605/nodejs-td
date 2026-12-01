/**
 * TD2 — Logique métier des joueurs. Ne connaît ni HTTP ni la base de données :
 * il travaille avec n'importe quel PlayerRepository et lève des erreurs métier.
 */
import type { LeaderboardEntry, Page, Player } from '../domain/types.ts';
import type { PlayerRepository } from '../repositories/player-repository.ts';

export class PlayerService {
  readonly repo: PlayerRepository;

  constructor(repo: PlayerRepository) {
    this.repo = repo;
  }

  /**
   * Inscrit un joueur (Elo 1200).
   * - nom de 2 à 20 caractères parmi [a-zA-Z0-9_-] → sinon ValidationError ;
   * - nom déjà pris → ConflictError.
   */
  async register(name: string): Promise<Player> {
    throw new Error('TODO(TD2): implémenter PlayerService.register');
  }

  /** Renvoie le joueur ou lève NotFoundError. */
  async getById(id: string): Promise<Player> {
    throw new Error('TODO(TD2): implémenter PlayerService.getById');
  }

  /** Une page du classement (pageSize ≤ 100, sinon ValidationError). */
  async leaderboard(page = 1, pageSize = 20): Promise<Page<LeaderboardEntry>> {
    throw new Error('TODO(TD2): implémenter PlayerService.leaderboard');
  }
}
