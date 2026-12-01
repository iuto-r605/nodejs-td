/**
 * TD4 — Helper Server-Sent Events.
 */
import type { FastifyReply } from 'fastify';

export interface SseConnection {
  /** Envoie un événement : « event: <event>\ndata: <JSON>\n\n ». */
  send(event: string, data: unknown): void;
  /** Termine le flux côté serveur. */
  close(): void;
  /** Enregistre un callback appelé quand la connexion se ferme (client parti ou close()). */
  onClose(cb: () => void): void;
}

/**
 * Transforme la réponse en flux SSE :
 * - prend la main sur la réponse (reply.hijack()) et écrit directement dans reply.raw ;
 * - en-têtes : content-type: text/event-stream, cache-control: no-cache ;
 * - envoie un commentaire « : ping » toutes les `heartbeatMs` ms (défaut 15 000) pour garder la connexion ouverte ;
 * - nettoie le timer à la fermeture.
 */
export function openSse(reply: FastifyReply, opts: { heartbeatMs?: number } = {}): SseConnection {
  throw new Error('TODO(TD4): implémenter openSse');
}
