/**
 * TD6 — JSON Web Token HS256, écrit « à la main » avec node:crypto pour comprendre le format.
 * En production, utilisez une bibliothèque éprouvée (jose, @fastify/jwt…).
 *
 * Format : base64url(header) + "." + base64url(payload) + "." + base64url(signature)
 *   header    = {"alg":"HS256","typ":"JWT"}
 *   payload   = vos champs + iat (date d'émission) + exp (expiration), en SECONDES depuis l'époque Unix
 *   signature = HMAC-SHA256(secret, "<header>.<payload>")
 */

export class InvalidTokenError extends Error {
  constructor(message = 'Jeton invalide') {
    super(message);
    this.name = 'InvalidTokenError';
  }
}

/** Signe un jeton qui expire dans `opts.expiresInSec` secondes (utilisez Date.now()). */
export function signJwt(payload: object, secret: string, opts: { expiresInSec: number }): string {
  throw new Error('TODO(TD6): implémenter signJwt');
}

/**
 * Vérifie le jeton et renvoie son payload.
 * Lève InvalidTokenError si : format incorrect, algorithme ≠ HS256, signature fausse
 * (comparaison avec timingSafeEqual), ou jeton expiré (exp ≤ maintenant).
 */
export function verifyJwt(token: string, secret: string): Record<string, unknown> {
  throw new Error('TODO(TD6): implémenter verifyJwt');
}
