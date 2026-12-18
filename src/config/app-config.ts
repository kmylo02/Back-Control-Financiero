import { ConfigService } from '@nestjs/config';

/**
 * Orígenes de las apps propias cuando no hay CORS_ORIGINS (solo fuera de producción;
 * en producción la variable es obligatoria):
 * web en desarrollo (ng serve), Ionic en el navegador y el WebView de Capacitor.
 */
export const DEV_CORS_ORIGINS = [
  'http://localhost:4200',
  'http://localhost:8100',
  'capacitor://localhost',
  'https://localhost',
  'http://localhost',
];

/**
 * CORS_ORIGINS: lista separada por comas. En producción debe incluir la web y los orígenes
 * del WebView de la app (`https://localhost` en Android y `capacitor://localhost` en iOS).
 */
export function corsOrigins(config: ConfigService): string[] {
  const raw = config.get<string>('CORS_ORIGINS');
  if (!raw?.trim()) return DEV_CORS_ORIGINS;
  return raw
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin !== '');
}

/** URL pública de la web, base de los enlaces de los correos. */
export function appUrl(config: ConfigService): string {
  return config.get<string>('APP_URL')?.trim() || 'http://localhost:4200';
}

/**
 * Saltos de proxy en los que se confía para leer la IP real (X-Forwarded-For).
 * Railway pone un proxy delante: 1. Con 0 se usa la IP de la conexión.
 */
export function trustProxyHops(config: ConfigService): number {
  const raw = config.get<string>('TRUST_PROXY');
  if (raw?.trim()) return Number(raw);
  return config.get<string>('NODE_ENV') === 'production' ? 1 : 0;
}
