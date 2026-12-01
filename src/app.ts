/**
 * Construction de l'application Fastify (sans écouter sur un port).
 * Les tests et `pnpm verify` appellent buildApp() puis app.inject(...) ou app.listen({ port: 0 }).
 */
import Fastify from 'fastify';
import type { FastifyInstance, FastifyServerOptions } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';

export interface AppOptions {
  /** TD3 : base SQLite à utiliser (sinon : base « :memory: » migrée). */
  db?: DatabaseSync;
  /** TD6 : active l'authentification. Absente → authentification désactivée. */
  auth?: { jwtSecret: string };
  /** Journalisation Fastify/pino (désactivée par défaut, activée par src/server.ts). */
  logger?: FastifyServerOptions['logger'];
}

export function buildApp(options: AppOptions = {}): FastifyInstance {
  const app = Fastify({ logger: options.logger ?? false });

  // TODO(TD2): gestionnaire d'erreurs (format unique { error: { code, message } }) et 404 JSON,
  //            repository en mémoire + PlayerService, routes GET /health, POST /players,
  //            GET /players/:id, GET /leaderboard.
  // TODO(TD3): base SQLite (options.db ou ':memory:'), migrations, repositories SQLite,
  //            POST /matches, GET /players/:id/matches.
  // TODO(TD4): bus d'événements (app.bus), WebSocket /ws/chat/:room, SSE /events/leaderboard.
  // TODO(TD5): GET /leaderboard.csv.
  // TODO(TD6): authentification si options.auth (sinon app.log.warn), rate limit, fermeture propre.

  return app;
}
