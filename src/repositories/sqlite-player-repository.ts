/**
 * TD3 — Repository SQLite : même contrat que InMemoryPlayerRepository.
 * Utilisez des requêtes préparées (db.prepare) avec des paramètres « ? », jamais de concaténation.
 */
import type { DatabaseSync } from 'node:sqlite';
import type { LeaderboardEntry, Page, Player } from '../domain/types.ts';
import type { PlayerRepository } from './player-repository.ts';

export class SqlitePlayerRepository implements PlayerRepository {
  readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  async create(name: string, elo = 1200): Promise<Player> {
    throw new Error('TODO(TD3): implémenter SqlitePlayerRepository.create');
  }

  async findById(id: string): Promise<Player | null> {
    throw new Error('TODO(TD3): implémenter SqlitePlayerRepository.findById');
  }

  async findByName(name: string): Promise<Player | null> {
    throw new Error('TODO(TD3): implémenter SqlitePlayerRepository.findByName');
  }

  async updateElo(id: string, elo: number): Promise<void> {
    throw new Error('TODO(TD3): implémenter SqlitePlayerRepository.updateElo');
  }

  async leaderboard(page: number, pageSize: number): Promise<Page<LeaderboardEntry>> {
    throw new Error('TODO(TD3): implémenter SqlitePlayerRepository.leaderboard');
  }
}
