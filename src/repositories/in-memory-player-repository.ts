/**
 * TD2 — Repository en mémoire (une Map suffit).
 */
import type { LeaderboardEntry, Page, Player } from '../domain/types.ts';
import type { PlayerRepository } from './player-repository.ts';

export class InMemoryPlayerRepository implements PlayerRepository {
  // TODO(TD2): choisir une structure de stockage (ex. Map<string, Player>).

  async create(name: string, elo = 1200): Promise<Player> {
    throw new Error('TODO(TD2): implémenter InMemoryPlayerRepository.create');
  }

  async findById(id: string): Promise<Player | null> {
    throw new Error('TODO(TD2): implémenter InMemoryPlayerRepository.findById');
  }

  async findByName(name: string): Promise<Player | null> {
    throw new Error('TODO(TD2): implémenter InMemoryPlayerRepository.findByName');
  }

  async updateElo(id: string, elo: number): Promise<void> {
    throw new Error('TODO(TD2): implémenter InMemoryPlayerRepository.updateElo');
  }

  async leaderboard(page: number, pageSize: number): Promise<Page<LeaderboardEntry>> {
    throw new Error('TODO(TD2): implémenter InMemoryPlayerRepository.leaderboard');
  }
}
