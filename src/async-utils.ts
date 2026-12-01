/**
 * TD1 — Petits utilitaires asynchrones (repris au TD4 et dans Arena).
 */

/** Erreur levée par withTimeout quand le délai est dépassé. */
export class TimeoutError extends Error {
  constructor(message = 'Délai dépassé') {
    super(message);
    this.name = 'TimeoutError';
  }
}

/**
 * Résout la promesse après `ms` millisecondes.
 * Si `signal` est annulé (avant ou pendant l'attente), rejette avec `signal.reason`
 * (une erreur AbortError) et supprime le timer.
 */
export function wait(ms: number, signal?: AbortSignal): Promise<void> {
  throw new Error('TODO(TD1): implémenter wait');
}

/**
 * Renvoie une promesse qui se comporte comme `promise`, mais rejette avec une
 * TimeoutError si elle n'est pas terminée au bout de `ms` millisecondes.
 * Le timer doit être supprimé dans tous les cas.
 */
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  throw new Error('TODO(TD1): implémenter withTimeout');
}
