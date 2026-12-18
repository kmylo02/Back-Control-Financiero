import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/app.setup';

interface LoginBody {
  access_token: string;
  user: { themePreference: string };
}

/** Cobro por defecto de una cuenta sin configurar (Fase 11): mensual, día 1, sin sueldo. */
const PAY = { payFrequency: 'monthly', payDays: [1], defaultSalaries: [] };

describe('Preferencias del usuario /api/me/preferences (e2e)', () => {
  let app: INestApplication<App>;
  let db: Connection;
  const runId = new Types.ObjectId().toString();
  const email = `prefs-${runId}@e2e.test`;
  const password = 'clave-de-prueba-123';
  let token: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get<Connection>(getConnectionToken());

    // Usuario "antiguo": insertado directo, sin el campo themePreference.
    await db.collection('users').insertOne({
      name: 'Usuario E2E',
      email,
      password: await bcrypt.hash(password, 10),
      currency: 'COP',
      isActive: true,
    });

    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email, password })
      .expect(201);
    const body = res.body as LoginBody;
    token = body.access_token;
    expect(body.user.themePreference).toBe('system');
  });

  afterAll(async () => {
    const user = await db.collection('users').findOne({ email });
    if (user) {
      await db.collection('categories').deleteMany({ userId: user._id });
      await db.collection('users').deleteOne({ _id: user._id });
    }
    await app.close();
  });

  const auth = () => ({ Authorization: `Bearer ${token}` });

  it('exige token', async () => {
    await request(app.getHttpServer()).get('/api/me/preferences').expect(401);
    await request(app.getHttpServer())
      .patch('/api/me/preferences')
      .send({ themePreference: 'dark' })
      .expect(401);
  });

  it('un usuario anterior al rediseño recibe "system" por defecto', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/me/preferences')
      .set(auth())
      .expect(200);
    expect(res.body).toEqual({ themePreference: 'system', ...PAY });
  });

  it('guarda el tema y lo devuelve en lecturas y logins posteriores', async () => {
    await request(app.getHttpServer())
      .patch('/api/me/preferences')
      .set(auth())
      .send({ themePreference: 'dark' })
      .expect(200, { themePreference: 'dark', ...PAY });

    await request(app.getHttpServer())
      .get('/api/me/preferences')
      .set(auth())
      .expect(200, { themePreference: 'dark', ...PAY });

    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email, password })
      .expect(201);
    expect((login.body as LoginBody).user.themePreference).toBe('dark');
  });

  it.each([{ themePreference: 'oscuro' }, { themePreference: null }])(
    'rechaza %p con 400 sin cambiar lo guardado',
    async (body) => {
      // Estado propio: no depende del orden de los casos anteriores.
      await request(app.getHttpServer())
        .patch('/api/me/preferences')
        .set(auth())
        .send({ themePreference: 'light' })
        .expect(200);
      await request(app.getHttpServer())
        .patch('/api/me/preferences')
        .set(auth())
        .send(body)
        .expect(400);
      await request(app.getHttpServer())
        .get('/api/me/preferences')
        .set(auth())
        .expect(200, { themePreference: 'light', ...PAY });
    },
  );

  it('descarta campos ajenos (no permite cambiar el correo por aquí)', async () => {
    await request(app.getHttpServer())
      .patch('/api/me/preferences')
      .set(auth())
      .send({ themePreference: 'light', email: 'otro@e2e.test' })
      .expect(200, { themePreference: 'light', ...PAY });
    const stored = await db.collection('users').findOne({ email });
    expect(stored?.themePreference).toBe('light');
  });
});
