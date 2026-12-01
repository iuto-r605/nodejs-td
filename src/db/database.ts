/**
 * TD3 — Ouverture de la base SQLite (node:sqlite) et migrations.
 */
import type { DatabaseSync } from 'node:sqlite';

/** Dossier des migrations SQL (migrations/NNN_nom.sql à la racine du projet). */
export const MIGRATIONS_DIR = new URL('../../migrations/', import.meta.url);

/**
 * Ouvre (ou crée) la base `path` (':memory:' pour une base en mémoire)
 * et active les clés étrangères (PRAGMA foreign_keys = ON).
 */
export function openDatabase(path: string): DatabaseSync {
  throw new Error('TODO(TD3): implémenter openDatabase');
}

/**
 * Applique, dans l'ordre, les fichiers migrations/*.sql pas encore appliqués.
 * - table de suivi : schema_migrations(version TEXT PRIMARY KEY, applied_at TEXT) ;
 * - version = nom du fichier sans « .sql » (ex. « 001_init ») ;
 * - renvoie la liste des versions appliquées par CET appel ([] si tout était déjà à jour).
 */
export function migrate(db: DatabaseSync): string[] {
  throw new Error('TODO(TD3): implémenter migrate');
}
