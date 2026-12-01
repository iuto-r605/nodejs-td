/**
 * TD2 (échauffement, 10 min) — Un serveur HTTP sans framework, avec node:http.
 *
 * - GET /health → 200, JSON {"status":"ok"}
 * - toute autre requête → 404, JSON (par ex. {"error":{"code":"NOT_FOUND","message":"…"}})
 * La fonction crée le serveur mais n'appelle pas listen().
 */
import type { Server } from 'node:http';

export function createVanillaServer(): Server {
  throw new Error('TODO(TD2): implémenter createVanillaServer');
}
