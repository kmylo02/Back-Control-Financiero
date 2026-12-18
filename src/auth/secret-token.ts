import { createHash, randomBytes } from 'node:crypto';

/**
 * Tokens secretos de un solo dueño (recuperación de contraseña, dispositivos de confianza).
 * Se entrega el valor en claro una sola vez; en la base solo queda su SHA-256. Con 32 bytes
 * aleatorios no hace falta sal ni un hash lento: no se pueden adivinar por fuerza bruta.
 */
export const SECRET_TOKEN_BYTES = 32;

/** 32 bytes en base64url: 43 caracteres de [A-Za-z0-9_-]. */
const SECRET_TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;

export function newSecretToken(): { token: string; hash: string } {
  const token = randomBytes(SECRET_TOKEN_BYTES).toString('base64url');
  return { token, hash: hashSecretToken(token) };
}

export function hashSecretToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Descarta sin consultar la base lo que ni siquiera tiene la forma de un token. */
export function isSecretTokenFormat(value: unknown): value is string {
  return typeof value === 'string' && SECRET_TOKEN_FORMAT.test(value);
}
