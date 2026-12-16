/**
 * Entorno de los tests e2e. Se carga antes que AppModule.
 *
 * Jest pone NODE_ENV=test, y con eso ConfigModule no lee el .env (que puede apuntar a
 * producción). Todas las variables que necesita la app se fijan aquí.
 *
 * Requiere la Mongo de desarrollo: docker compose -f ../docker-compose.dev.yml up -d
 * (publicada en localhost:27018). Para otra base local:
 * MONGODB_URI_E2E=mongodb://localhost:27017/otra-base npm run test:e2e
 */
import { describeMongoTarget } from '../src/migrations/mongo-target';

const uri =
  process.env.MONGODB_URI_E2E ??
  'mongodb://localhost:27018/control-financiero-e2e';

if (!describeMongoTarget(uri).isLocal) {
  throw new Error('Los tests e2e solo corren contra una Mongo local.');
}

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = uri;
process.env.JWT_SECRET = 'solo-para-tests-e2e-'.padEnd(48, 'x');
process.env.TRUST_PROXY = '1'; // las pruebas simulan clientes distintos con X-Forwarded-For
