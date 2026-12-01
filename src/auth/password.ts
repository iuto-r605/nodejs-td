/**
 * TD6 — Hachage des mots de passe avec scrypt (node:crypto).
 */

/**
 * Hache `password` avec un sel aléatoire (16 octets) et renvoie une chaîne
 * au format « scrypt$<sel en hex>$<hash en hex> ».
 * Utilisez la version asynchrone de scrypt (promisify) : elle ne bloque pas la boucle.
 */
export async function hashPassword(password: string): Promise<string> {
  throw new Error('TODO(TD6): implémenter hashPassword');
}

/**
 * Vérifie `password` contre une valeur produite par hashPassword.
 * Comparaison en temps constant (crypto.timingSafeEqual).
 * Une valeur stockée mal formée → false (jamais d'exception).
 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  throw new Error('TODO(TD6): implémenter verifyPassword');
}
