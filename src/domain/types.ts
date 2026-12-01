/**
 * Types du domaine, partagés par tous les TD (et repris tels quels dans le TP Arena).
 * Fichier fourni : ne le modifiez pas.
 */

export interface Player {
  id: string;
  name: string;
  elo: number;
}

/** Score du joueur A : 1 = victoire de A, 0.5 = nul, 0 = défaite de A. */
export type Score = 0 | 0.5 | 1;

/** Match tel qu'il est saisi (les joueurs sont désignés par leur nom). */
export interface MatchInput {
  playerA: string;
  playerB: string;
  scoreA: Score;
  playedAt?: string;
}

/** Match enregistré en base (les joueurs sont désignés par leur id). */
export interface MatchRecord {
  id: string;
  playerAId: string;
  playerBId: string;
  scoreA: Score;
  playedAt: string;
  eloBeforeA: number;
  eloBeforeB: number;
  eloAfterA: number;
  eloAfterB: number;
}

export interface LeaderboardEntry {
  rank: number;
  id: string;
  name: string;
  elo: number;
}

export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}
