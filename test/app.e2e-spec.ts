import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/app.setup';
import type { HealthPayload } from './../src/health/health.controller';

describe('App (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app); // misma configuración que main.ts
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /health responde ok con la base conectada (sin prefijo /api)', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    const body = res.body as HealthPayload;
    expect(body.status).toBe('ok');
    expect(body.db).toBe('connected');
  });

  it('GET /api/health no existe', async () => {
    await request(app.getHttpServer()).get('/api/health').expect(404);
  });

  it('las rutas de la API exigen token', async () => {
    await request(app.getHttpServer()).get('/api/categories').expect(401);
    await request(app.getHttpServer()).get('/api/auth/profile').expect(401);
  });

  it('un token inválido responde 401', async () => {
    await request(app.getHttpServer())
      .get('/api/categories')
      .set('Authorization', 'Bearer no.es.un.jwt')
      .expect(401);
  });
});
