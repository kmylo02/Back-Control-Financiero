import { ExecutionContext, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { ThrottlerModuleOptions } from '@nestjs/throttler';
import { createHash } from 'node:crypto';
import { normalizeEmail } from '../transforms/normalize-email';

/** Un límite: `limit` peticiones cada `ttl` milisegundos. */
export interface RateWindow {
  limit: number;
  ttl: number;
}

/** Límites extra de una ruta sensible (login, registro, recuperación…). */
export interface AuthRateLimitOptions {
  /** Por IP del cliente (con `trust proxy`, la IP real detrás del proxy de Railway). */
  ip: RateWindow;
  /** Por el campo `email` del cuerpo: frena ataques a una cuenta desde muchas IP. */
  email?: RateWindow;
}

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;

const AUTH_RATE_LIMIT = 'cf:auth-rate-limit';

/** Marca una ruta con límites propios por IP y, opcionalmente, por correo. */
export const AuthRateLimit = (options: AuthRateLimitOptions) =>
  SetMetadata(AUTH_RATE_LIMIT, options);

/** Límite general por IP para toda la API (protege de abuso, no de fuerza bruta). */
export const GLOBAL_RATE_LIMIT: RateWindow = { limit: 300, ttl: MINUTE };

export const RATE_LIMIT_MESSAGE =
  'Demasiados intentos. Espera unos minutos e intenta de nuevo.';

/**
 * Opciones de @nestjs/throttler. Tres contadores:
 * - `global`: todas las rutas, por IP.
 * - `auth-ip` y `auth-email`: solo las rutas con @AuthRateLimit, con sus propios límites.
 *
 * El contador por correo usa un hash del correo normalizado (no guarda el correo en memoria)
 * y cuenta igual exista o no la cuenta, así que no sirve para saber qué correos existen.
 *
 * El almacenamiento es en memoria: sirve con una sola instancia (Railway hoy). Con varias
 * instancias habría que pasar a un almacenamiento compartido (p. ej. Redis).
 */
export function rateLimitOptions(reflector: Reflector): ThrottlerModuleOptions {
  const read = (context: ExecutionContext) =>
    reflector.getAllAndOverride<AuthRateLimitOptions | undefined>(
      AUTH_RATE_LIMIT,
      [context.getHandler(), context.getClass()],
    );

  return {
    errorMessage: RATE_LIMIT_MESSAGE,
    throttlers: [
      { name: 'global', ...GLOBAL_RATE_LIMIT },
      {
        name: 'auth-ip',
        skipIf: (ctx) => !read(ctx),
        limit: (ctx) => read(ctx)?.ip.limit ?? Number.MAX_SAFE_INTEGER,
        ttl: (ctx) => read(ctx)?.ip.ttl ?? MINUTE,
      },
      {
        name: 'auth-email',
        skipIf: (ctx) => !read(ctx)?.email || !emailOf(ctx),
        limit: (ctx) => read(ctx)?.email?.limit ?? Number.MAX_SAFE_INTEGER,
        ttl: (ctx) => read(ctx)?.email?.ttl ?? MINUTE,
        getTracker: (_req, ctx) => hashEmail(emailOf(ctx) ?? ''),
      },
    ],
  };
}

function emailOf(context: ExecutionContext): string | undefined {
  const body: unknown = context
    .switchToHttp()
    .getRequest<{ body?: unknown }>().body;
  if (!body || typeof body !== 'object') return undefined;
  const email = normalizeEmail((body as { email?: unknown }).email);
  return typeof email === 'string' && email !== '' ? email : undefined;
}

function hashEmail(email: string): string {
  return createHash('sha256').update(email).digest('hex');
}
