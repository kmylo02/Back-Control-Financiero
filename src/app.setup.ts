import { INestApplication, ValidationPipe } from '@nestjs/common';

/**
 * Configuración HTTP común a main.ts y a los tests e2e, para que los e2e prueben exactamente
 * las mismas rutas y validaciones que producción.
 */
export function configureApp(app: INestApplication): void {
  // /health queda fuera del prefijo: Railway hace el healthcheck en /health.
  app.setGlobalPrefix('api', { exclude: ['health'] });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  // TODO(Fase 2): restringir orígenes (hoy acepta cualquiera).
  app.enableCors();
}
