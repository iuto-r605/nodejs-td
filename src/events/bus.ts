/**
 * TD4 — Bus d'événements interne de l'application. Fichier fourni.
 *
 * buildApp() en crée UN et le rend accessible partout via `app.bus` (app.decorate).
 * Le typage générique d'EventEmitter vérifie le nom des événements et leur payload.
 */
import { EventEmitter } from 'node:events';
import type { MatchRecord } from '../domain/types.ts';

export interface BusEvents {
  /** Émis après chaque match enregistré (POST /matches). */
  'match:recorded': [match: MatchRecord];
}

export class EventBus extends EventEmitter<BusEvents> {}

declare module 'fastify' {
  interface FastifyInstance {
    bus: EventBus;
  }
}
