import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/app.setup';
import { RATE_LIMIT_MESSAGE } from './../src/common/rate-limit/rate-limit';

describe('Límite de intentos en las rutas de acceso (e2e)', () => {
  let app: INestApplication<App>;
  let db: Connection;
  const runId = new Types.ObjectId().toString();
  const server = () => app.getHttpServer();

  /** Cada prueba llega desde su propia IP (TRUST_PROXY=1): los cupos por IP no se mezclan. */
  let clientIp = '10.0.0.1';
  let ipCounter = 0;
  const api = () => request.agent(server()).set('X-Forwarded-For', clientIp);
  beforeEach(() => {
    ipCounter++;
    clientIp = `10.${(ipCounter >> 8) & 255}.${ipCounter & 255}.${Math.floor(Math.random() * 250) + 1}`;
  });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get<Connection>(getConnectionToken());
  });

  afterAll(async () => {
    await db.collection('users').deleteMany({ email: /@rl\.e2e\.test$/ });
    await app.close();
  });

  it('login: tras 10 intentos sobre un mismo correo responde 429 aunque la contraseña sea la correcta', async () => {
    const email = `victima-${runId}@rl.e2e.test`;
    await api()
      .post('/api/auth/register')
      .send({ name: 'Víctima', email, password: 'clave-segura-1' })
      .expect(201);

    const statuses: number[] = [];
    for (let i = 0; i < 10; i++) {
      const res = await api()
        .post('/api/auth/login')
        .send({ email, password: `incorrecta-${i}` });
      statuses.push(res.status);
    }
    expect(statuses.every((s) => s === 401)).toBe(true);

    const blocked = await api()
      .post('/api/auth/login')
      .send({ email, password: 'clave-segura-1' })
      .expect(429);
    expect(JSON.stringify(blocked.body)).toContain(RATE_LIMIT_MESSAGE);
  });

  it('el límite por correo no distingue mayúsculas ni espacios', async () => {
    const email = `mezcla-${runId}@rl.e2e.test`;
    for (let i = 0; i < 10; i++) {
      await api()
        .post('/api/auth/login')
        .send({
          email: i % 2 ? email.toUpperCase() : ` ${email} `,
          password: 'x',
        });
    }
    await api()
      .post('/api/auth/login')
      .send({ email, password: 'x' })
      .expect(429);
  });

  it('forgot-password: 5 solicitudes por hora y correo; la 6.ª responde 429 igual exista o no la cuenta', async () => {
    const email = `fantasma-${runId}@rl.e2e.test`; // no existe
    for (let i = 0; i < 5; i++) {
      await api().post('/api/auth/forgot-password').send({ email }).expect(200);
    }
    await api().post('/api/auth/forgot-password').send({ email }).expect(429);
  });

  it('login: una misma IP puede probar 20 correos distintos en 5 min; el 21.º responde 429, y otra IP no se ve afectada', async () => {
    for (let i = 0; i < 20; i++) {
      await api()
        .post('/api/auth/login')
        .send({ email: `ip-${i}-${runId}@rl.e2e.test`, password: 'x' })
        .expect(401);
    }
    await api()
      .post('/api/auth/login')
      .send({ email: `ip-21-${runId}@rl.e2e.test`, password: 'x' })
      .expect(429);
    // Otra IP (otro cliente detrás del proxy) sigue pudiendo intentar.
    await request
      .agent(server())
      .set('X-Forwarded-For', '203.0.113.77')
      .post('/api/auth/login')
      .send({ email: `ip-22-${runId}@rl.e2e.test`, password: 'x' })
      .expect(401);
  });

  it('otro correo no se ve afectado por el bloqueo de uno', async () => {
    await api()
      .post('/api/auth/login')
      .send({ email: `libre-${runId}@rl.e2e.test`, password: 'x' })
      .expect(401);
  });

  it('las rutas sin límite propio no se bloquean (health)', async () => {
    await api().get('/health').expect(200);
  });
});
