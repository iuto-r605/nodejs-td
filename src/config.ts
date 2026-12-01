/**
 * TD6 — Configuration par variables d'environnement, validée au démarrage.
 *
 *   PORT       (défaut 3000, entier entre 0 et 65535)
 *   DB_PATH    (défaut ./data/td.db)
 *   JWT_SECRET (obligatoire, au moins 32 caractères)
 *   LOG_LEVEL  (défaut info ; fatal | error | warn | info | debug | trace | silent)
 */

export type LogLevel = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';

export interface Config {
  port: number;
  dbPath: string;
  jwtSecret: string;
  logLevel: LogLevel;
}

/** Configuration invalide : `problems` liste TOUS les problèmes (pas seulement le premier). */
export class ConfigError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`Configuration invalide :\n- ${problems.join('\n- ')}`);
    this.name = 'ConfigError';
    this.problems = problems;
  }
}

/** Lit et valide la configuration ; lève ConfigError en cas de problème. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  throw new Error('TODO(TD6): implémenter loadConfig');
}
