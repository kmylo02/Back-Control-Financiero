/**
 * Validación de variables de entorno al arrancar. Si falta algo o es inseguro, la app no
 * arranca y el mensaje dice qué variable revisar (nunca su valor).
 */

/** Largo mínimo del secreto con que se firman los JWT (HS256): 32 bytes de entropía. */
export const MIN_JWT_SECRET_LENGTH = 32;

export function validateEnv(
  config: Record<string, unknown>,
): Record<string, unknown> {
  const errors: string[] = [];

  const mongoUri = config.MONGODB_URI;
  if (typeof mongoUri !== 'string' || mongoUri.trim() === '') {
    errors.push('falta MONGODB_URI');
  }

  const jwtSecret = config.JWT_SECRET;
  if (typeof jwtSecret !== 'string' || jwtSecret.trim() === '') {
    errors.push('falta JWT_SECRET');
  } else if (jwtSecret.length < MIN_JWT_SECRET_LENGTH) {
    errors.push(
      `JWT_SECRET debe tener al menos ${MIN_JWT_SECRET_LENGTH} caracteres ` +
        '(genera uno con: openssl rand -base64 48)',
    );
  }

  if (errors.length > 0) {
    throw new Error(`Configuración inválida: ${errors.join('; ')}.`);
  }
  return config;
}
