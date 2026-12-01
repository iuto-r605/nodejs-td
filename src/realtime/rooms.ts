/**
 * TD4 — Salons de diffusion (indépendants du WebSocket : un client = un id + une fonction send).
 */

export interface RoomClient {
  id: string;
  send(data: string): void;
}

export class RoomManager {
  // TODO(TD4): structure de stockage, par ex. Map<roomId, Map<clientId, RoomClient>>.

  /** Ajoute le client au salon (le salon est créé au besoin). */
  join(roomId: string, client: RoomClient): void {
    throw new Error('TODO(TD4): implémenter RoomManager.join');
  }

  /** Retire le client ; un salon vide est supprimé. */
  leave(roomId: string, clientId: string): void {
    throw new Error('TODO(TD4): implémenter RoomManager.leave');
  }

  /** Envoie `message` (sérialisé en JSON une seule fois) à tous les clients du salon, sauf `exceptId`. */
  broadcast(roomId: string, message: object, exceptId?: string): void {
    throw new Error('TODO(TD4): implémenter RoomManager.broadcast');
  }

  /** Nombre de clients dans le salon (0 s'il n'existe pas). */
  size(roomId: string): number {
    throw new Error('TODO(TD4): implémenter RoomManager.size');
  }
}
