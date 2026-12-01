/**
 * TD5 — Parseur CSV en stream.
 *
 * Format : en-tête obligatoire « playerA,playerB,scoreA,playedAt », puis une ligne par match.
 * Exemple : « alice,bob,1,2025-01-01T10:00:00.000Z » (playedAt peut être vide).
 */
import type { Transform } from 'node:stream';

/** Payload de l'événement `invalid`. `line` = numéro de ligne dans le fichier (l'en-tête est la ligne 1). */
export interface InvalidLine {
  line: number;
  reason: string;
}

/**
 * Crée un Transform :
 * - entrée : morceaux (chunks) de texte ou Buffer, coupés n'importe où (y compris au milieu d'une ligne) ;
 * - sortie (objectMode) : un MatchInput par ligne valide ;
 * - ligne invalide → événement `invalid` ({ line, reason }) et la ligne est ignorée ;
 * - lignes vides ignorées ; en-tête absent ou incorrect → erreur du stream.
 */
export function createMatchCsvParser(): Transform {
  throw new Error('TODO(TD5): implémenter createMatchCsvParser');
}
