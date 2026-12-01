/**
 * TD2 — Contrat d'accès aux joueurs. Fichier fourni.
 *
 * Deux implémentations : en mémoire (TD2) et SQLite (TD3).
 * Les méthodes sont asynchrones même si l'implémentation ne l'est pas :
 * le reste de l'application n'a pas à savoir où sont stockées les données.
 */
import type { LeaderboardEntry, Page, Player } from '../domain/types.ts';

export interface PlayerRepository {
  /** Crée un joueur (Elo 1200 par défaut) avec un id `crypto.randomUUID()`. */
  create(name: string, elo?: number): Promise<Player>;
  findById(id: string): Promise<Player | null>;
  findByName(name: string): Promise<Player | null>;
  updateElo(id: string, elo: number): Promise<void>;
  /** Page `page` (à partir de 1), triée par Elo décroissant puis nom croissant. */
  leaderboard(page: number, pageSize: number): Promise<Page<LeaderboardEntry>>;
}
