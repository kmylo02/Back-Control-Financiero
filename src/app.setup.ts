import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { corsOrigins, trustProxyHops } from './config/app-config';

/**
 * Configuración HTTP común a main.ts y a los tests e2e, para que los e2e prueben exactamente
 * las mismas rutas y validaciones que producción.
 */
export function configureApp(app: INestApplication): void {
  const config = app.get(ConfigService);

  // Detrás del proxy de Railway, req.ip sería la IP del proxy y el límite de intentos
  // contaría a todos los usuarios juntos. Se confía solo en los saltos indicados.
  const hops = trustProxyHops(config);
  if (hops > 0) {
    (
      app.getHttpAdapter().getInstance() as { set(k: string, v: unknown): void }
    ).set('trust proxy', hops);
  }

  // /health queda fuera del prefijo: Railway hace el healthcheck en /health.
  app.setGlobalPrefix('api', { exclude: ['health'] });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));

  // Solo las apps propias (CORS_ORIGINS). La autenticación es por Bearer, no por cookies.
  app.enableCors({
    origin: corsOrigins(config),
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    maxAge: 600,
  });
}
