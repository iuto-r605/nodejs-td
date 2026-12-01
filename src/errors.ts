/**
 * Erreurs métier. Les services lèvent ces erreurs ; le gestionnaire d'erreurs
 * de Fastify (setErrorHandler) les traduit en réponse HTTP au format unique :
 *   { "error": { "code": "NOT_FOUND", "message": "…" } }
 *
 * Fichier fourni.
 */

export type ErrorCode =
  | 'NOT_FOUND'
  | 'VALIDATION'
  | 'CONFLICT'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'RATE_LIMITED'
  | 'INTERNAL';

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly statusCode: number;
  constructor(code: ErrorCode, statusCode: number, message: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.statusCode = statusCode;
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Ressource introuvable') {
    super('NOT_FOUND', 404, message);
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Données invalides') {
    super('VALIDATION', 400, message);
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Conflit') {
    super('CONFLICT', 409, message);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Authentification requise') {
    super('UNAUTHORIZED', 401, message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Accès interdit') {
    super('FORBIDDEN', 403, message);
  }
}
