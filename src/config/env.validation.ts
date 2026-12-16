import { MAIL_PROVIDERS, type MailProvider } from '../mail/mail.port';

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

  const production = config.NODE_ENV === 'production';
  const present = (key: string) =>
    typeof config[key] === 'string' && config[key].trim() !== '';

  // Sin estas dos, en producción la API quedaría abierta a cualquier origen o enviaría
  // enlaces de recuperación a localhost: mejor no arrancar.
  for (const key of ['APP_URL', 'CORS_ORIGINS']) {
    if (production && !present(key)) errors.push(`falta ${key}`);
  }
  if (present('APP_URL') && !isHttpUrl(config.APP_URL as string, production)) {
    errors.push(
      production
        ? 'APP_URL debe ser una URL https:// sin barra final'
        : 'APP_URL debe ser una URL http(s):// sin barra final',
    );
  }

  const provider = present('MAIL_PROVIDER')
    ? (config.MAIL_PROVIDER as string)
    : 'log';
  if (!MAIL_PROVIDERS.includes(provider as MailProvider)) {
    errors.push(`MAIL_PROVIDER debe ser uno de: ${MAIL_PROVIDERS.join(', ')}`);
  } else if (provider !== 'log') {
    for (const key of ['MAIL_API_KEY', 'MAIL_FROM']) {
      if (!present(key))
        errors.push(`falta ${key} (MAIL_PROVIDER=${provider})`);
    }
  }

  if (
    present('TRUST_PROXY') &&
    !/^\d{1,2}$/.test(config.TRUST_PROXY as string)
  ) {
    errors.push('TRUST_PROXY debe ser un número de saltos (0, 1, 2…)');
  }

  if (errors.length > 0) {
    throw new Error(`Configuración inválida: ${errors.join('; ')}.`);
  }
  return config;
}

function isHttpUrl(value: string, httpsOnly: boolean): boolean {
  if (value.endsWith('/')) return false;
  try {
    const url = new URL(value);
    return httpsOnly
      ? url.protocol === 'https:'
      : url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}
