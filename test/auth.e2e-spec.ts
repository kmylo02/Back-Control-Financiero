import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getConnectionToken } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/app.setup';
import { MailMessage, MailSender } from './../src/mail/mail.port';
import { FORGOT_PASSWORD_MESSAGE } from './../src/auth/password-reset/password-reset.service';
import {
  CURRENT_PRIVACY_VERSION,
  CURRENT_TERMS_VERSION,
} from './../src/legal/legal-versions';

class FakeMail extends MailSender {
  sent: MailMessage[] = [];
  send(message: MailMessage): Promise<void> {
    this.sent.push(message);
    return Promise.resolve();
  }
}

interface Session {
  access_token: string;
  user: { id: string; email: string; mustAcceptTerms: boolean };
  device?: { deviceId: string; deviceToken: string };
}

describe('Acceso: registro, recuperación y dispositivos (e2e)', () => {
  let app: INestApplication<App>;
  let db: Connection;
  let mail: FakeMail;
  const runId = new Types.ObjectId().toString();
  const emails: string[] = [];
  const newEmail = (tag: string) => {
    const email = `${tag}-${runId}@e2e.test`;
    emails.push(email);
    return email;
  };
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
    mail = new FakeMail();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailSender)
      .useValue(mail)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get<Connection>(getConnectionToken());
  });

  afterAll(async () => {
    const users = await db
      .collection('users')
      .find({ email: { $in: emails } })
      .toArray();
    const ids = users.map((u) => u._id);
    await db.collection('categories').deleteMany({ userId: { $in: ids } });
    await db
      .collection('password_reset_tokens')
      .deleteMany({ userId: { $in: ids } });
    await db.collection('trusted_devices').deleteMany({ userId: { $in: ids } });
    await db.collection('users').deleteMany({ _id: { $in: ids } });
    await app.close();
  });

  beforeEach(() => {
    mail.sent = [];
  });

  async function register(
    email: string,
    extra: Record<string, unknown> = {},
    password = 'clave-segura-1',
  ): Promise<Session> {
    const res = await api()
      .post('/api/auth/register')
      .send({ name: 'Ana E2E', email, password, ...extra })
      .expect(201);
    return res.body as Session;
  }

  const login = (email: string, password: string) =>
    api().post('/api/auth/login').send({ email, password });

  /** El correo sale en segundo plano: se espera a que llegue. */
  async function waitForMail(count = 1): Promise<void> {
    for (let i = 0; i < 50 && mail.sent.length < count; i++) {
      await new Promise((r) => setTimeout(r, 20));
    }
    expect(mail.sent.length).toBeGreaterThanOrEqual(count);
  }

  const tokenFrom = (message: MailMessage) =>
    /token=([A-Za-z0-9_-]{43})/.exec(message.text)![1];

  describe('registro', () => {
    it('exige contraseña de al menos 8 caracteres', async () => {
      const res = await api()
        .post('/api/auth/register')
        .send({ name: 'Ana', email: newEmail('corta'), password: '1234567' })
        .expect(400);
      expect(JSON.stringify(res.body)).toContain('al menos 8');
    });

    it('rechaza contraseñas de más de 72 bytes (bcrypt las truncaría)', async () => {
      await api()
        .post('/api/auth/register')
        .send({
          name: 'Ana',
          email: newEmail('larga'),
          password: 'a'.repeat(73),
        })
        .expect(400);
    });

    it('normaliza el correo: mayúsculas y espacios no crean otra cuenta ni rompen el login', async () => {
      const email = newEmail('norm');
      await register(`  ${email.toUpperCase()} `);
      await login(email, 'clave-segura-1').expect(201);
      await login(email.toUpperCase(), 'clave-segura-1').expect(201);
      await api()
        .post('/api/auth/register')
        .send({
          name: 'Otra',
          email: email.toUpperCase(),
          password: 'clave-segura-1',
        })
        .expect(409);
    });

    it('guarda versión, fecha e IP de la aceptación de términos', async () => {
      const email = newEmail('terminos');
      const session = await register(email, { acceptTerms: true });
      expect(session.user.mustAcceptTerms).toBe(false);
      const stored = await db.collection('users').findOne({ email });
      expect(stored).toMatchObject({
        termsVersion: CURRENT_TERMS_VERSION,
        privacyVersion: CURRENT_PRIVACY_VERSION,
      });
      expect(stored?.termsAcceptedAt).toBeInstanceOf(Date);
      expect(stored?.termsAcceptedIp).toBeTruthy();
    });

    it('rechaza acceptTerms=false', async () => {
      await api()
        .post('/api/auth/register')
        .send({
          name: 'Ana',
          email: newEmail('noacepta'),
          password: 'clave-segura-1',
          acceptTerms: false,
        })
        .expect(400);
    });

    it('sin acceptTerms (app anterior) la cuenta queda pendiente y puede aceptar después', async () => {
      const session = await register(newEmail('pendiente'));
      expect(session.user.mustAcceptTerms).toBe(true);
      const res = await api()
        .post('/api/auth/accept-terms')
        .set('Authorization', `Bearer ${session.access_token}`)
        .expect(200);
      expect((res.body as Session['user']).mustAcceptTerms).toBe(false);
    });
  });

  describe('inicio de sesión', () => {
    it('responde igual con correo inexistente que con contraseña errónea', async () => {
      const email = newEmail('login');
      await register(email);
      const wrongPass = await login(email, 'otra-clave-123').expect(401);
      const noUser = await login(newEmail('fantasma'), 'otra-clave-123').expect(
        401,
      );
      expect(noUser.body).toEqual(wrongPass.body);
    });

    it('las cuentas con contraseña corta (regla vieja) siguen entrando', async () => {
      const email = newEmail('vieja');
      await db.collection('users').insertOne({
        name: 'Vieja',
        email,
        password: await bcrypt.hash('abc123', 10),
        currency: 'COP',
        isActive: true,
      });
      await login(email, 'abc123').expect(201);
    });

    it('un token anterior al rediseño (sin tv, con email) sigue valiendo', async () => {
      const session = await register(newEmail('legacy'));
      const legacy = app
        .get(JwtService)
        .sign({ sub: session.user.id, email: session.user.email });
      await api()
        .get('/api/auth/profile')
        .set('Authorization', `Bearer ${legacy}`)
        .expect(200);
    });

    it('el token ya no lleva el correo', async () => {
      const session = await register(newEmail('payload'));
      const payload = app
        .get(JwtService)
        .decode<Record<string, unknown>>(session.access_token);
      expect(payload).not.toHaveProperty('email');
      expect(payload.tv).toBe(0);
    });
  });

  describe('recuperación de contraseña', () => {
    it('responde 200 con el mismo mensaje exista o no el correo, y solo envía si existe', async () => {
      const email = newEmail('olvido');
      await register(email);

      const known = await api()
        .post('/api/auth/forgot-password')
        .send({ email })
        .expect(200);
      const unknown = await api()
        .post('/api/auth/forgot-password')
        .send({ email: newEmail('nadie') })
        .expect(200);

      expect(known.body).toEqual({ message: FORGOT_PASSWORD_MESSAGE });
      expect(unknown.body).toEqual(known.body);
      await waitForMail();
      await new Promise((r) => setTimeout(r, 100));
      expect(mail.sent).toHaveLength(1);
      expect(mail.sent[0].to).toBe(email);
    });

    it('flujo completo: enlace → nueva contraseña → sesiones viejas revocadas → enlace de un solo uso', async () => {
      const email = newEmail('flujo');
      const before = await register(email);
      await api().post('/api/auth/forgot-password').send({ email }).expect(200);
      await waitForMail();
      const token = tokenFrom(mail.sent[0]);

      // Solo se guarda el hash.
      const stored = await db.collection('password_reset_tokens').findOne({
        userId: new Types.ObjectId(before.user.id),
      });
      expect(JSON.stringify(stored)).not.toContain(token);
      expect(stored?.tokenHash).toHaveLength(64);

      await api()
        .get('/api/auth/reset-password/validate')
        .query({ token })
        .expect(200, { valid: true });

      // Contraseña corta: se rechaza y el enlace sigue sirviendo.
      await api()
        .post('/api/auth/reset-password')
        .send({ token, password: 'corta' })
        .expect(400);
      await api()
        .get('/api/auth/reset-password/validate')
        .query({ token })
        .expect(200, { valid: true });

      await api()
        .post('/api/auth/reset-password')
        .send({ token, password: 'clave-nueva-99' })
        .expect(200);

      // La sesión abierta antes del cambio ya no sirve.
      await api()
        .get('/api/auth/profile')
        .set('Authorization', `Bearer ${before.access_token}`)
        .expect(401);
      // La contraseña vieja no entra, la nueva sí.
      await login(email, 'clave-segura-1').expect(401);
      const after = (await login(email, 'clave-nueva-99').expect(201))
        .body as Session;
      await api()
        .get('/api/auth/profile')
        .set('Authorization', `Bearer ${after.access_token}`)
        .expect(200);

      // Aviso de "tu contraseña cambió".
      await waitForMail(2);
      expect(mail.sent[1].subject).toBe('Tu contraseña cambió');

      // El enlace no se puede reusar.
      await api()
        .get('/api/auth/reset-password/validate')
        .query({ token })
        .expect(200, { valid: false });
      await api()
        .post('/api/auth/reset-password')
        .send({ token, password: 'otra-clave-123' })
        .expect(400);
    });

    it('una solicitud nueva invalida el enlace anterior', async () => {
      const email = newEmail('dos');
      await register(email);
      for (let i = 0; i < 2; i++) {
        await api()
          .post('/api/auth/forgot-password')
          .send({ email })
          .expect(200);
      }
      await waitForMail(2);
      const [first, second] = mail.sent.map(tokenFrom);
      await api()
        .get('/api/auth/reset-password/validate')
        .query({ token: first })
        .expect(200, { valid: false });
      await api()
        .get('/api/auth/reset-password/validate')
        .query({ token: second })
        .expect(200, { valid: true });
    });

    it('un enlace vencido (30 min) no sirve', async () => {
      const email = newEmail('vence');
      const session = await register(email);
      await api().post('/api/auth/forgot-password').send({ email }).expect(200);
      await waitForMail();
      const token = tokenFrom(mail.sent[0]);

      const record = await db
        .collection('password_reset_tokens')
        .findOne({ userId: new Types.ObjectId(session.user.id) });
      const { expiresAt, createdAt } = record as unknown as {
        expiresAt: Date;
        createdAt: Date;
      };
      const minutes = (expiresAt.getTime() - createdAt.getTime()) / 60_000;
      expect(minutes).toBeCloseTo(30, 1);

      await db
        .collection('password_reset_tokens')
        .updateOne(
          { _id: record!._id },
          { $set: { expiresAt: new Date(Date.now() - 1000) } },
        );
      await api()
        .get('/api/auth/reset-password/validate')
        .query({ token })
        .expect(200, { valid: false });
      await api()
        .post('/api/auth/reset-password')
        .send({ token, password: 'clave-nueva-99' })
        .expect(400);
    });

    it('tokens con formato inválido responden como uno vencido', async () => {
      await api()
        .get('/api/auth/reset-password/validate')
        .query({ token: 'x' })
        .expect(200, { valid: false });
      await api()
        .post('/api/auth/reset-password')
        .send({ token: '{"$ne":null}', password: 'clave-nueva-99' })
        .expect(400);
    });

    it('dos canjes simultáneos del mismo enlace: solo uno gana', async () => {
      const email = newEmail('carrera');
      await register(email);
      await api().post('/api/auth/forgot-password').send({ email }).expect(200);
      await waitForMail();
      const token = tokenFrom(mail.sent[0]);
      const results = await Promise.all(
        ['clave-nueva-111', 'clave-nueva-222'].map((password) =>
          api().post('/api/auth/reset-password').send({ token, password }),
        ),
      );
      expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
    });
  });

  describe('acceso con huella (dispositivos de confianza)', () => {
    const device = (token: string) =>
      api()
        .post('/api/auth/devices')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Pixel de prueba',
          platform: 'android',
          password: 'clave-segura-1',
        });

    it('activar la huella exige la contraseña actual (un JWT robado no basta)', async () => {
      const session = await register(newEmail('huella-pwd'));
      const bearer = `Bearer ${session.access_token}`;
      await api()
        .post('/api/auth/devices')
        .set('Authorization', bearer)
        .send({ platform: 'android', password: 'incorrecta-123' })
        .expect(401);
      await api()
        .post('/api/auth/devices')
        .set('Authorization', bearer)
        .send({ platform: 'android' })
        .expect(400);
    });

    it('canjea el token del dispositivo por una sesión nueva', async () => {
      const session = await register(newEmail('huella'));
      const cred = (await device(session.access_token).expect(201))
        .body as NonNullable<Session['device']>;

      const entry = await api()
        .post('/api/auth/device-login')
        .send(cred)
        .expect(201);
      const body = entry.body as Session;
      expect(body.user.id).toBe(session.user.id);
      expect(body).not.toHaveProperty('device');
      await api()
        .get('/api/auth/profile')
        .set('Authorization', `Bearer ${body.access_token}`)
        .expect(200);
      // El mismo token sigue sirviendo (no rota; se revoca por dispositivo).
      await api().post('/api/auth/device-login').send(cred).expect(201);
    });

    it('un token equivocado no sirve y no revoca el dispositivo', async () => {
      const session = await register(newEmail('adivina'));
      const cred = (await device(session.access_token).expect(201))
        .body as NonNullable<Session['device']>;
      await api()
        .post('/api/auth/device-login')
        .send({ deviceId: cred.deviceId, deviceToken: 'a'.repeat(43) })
        .expect(401);
      await api().post('/api/auth/device-login').send(cred).expect(201);
    });

    it('un dispositivo sin uso por más de 90 días deja de servir', async () => {
      const session = await register(newEmail('inactivo'));
      const cred = (await device(session.access_token).expect(201))
        .body as NonNullable<Session['device']>;
      await db
        .collection('trusted_devices')
        .updateOne(
          { _id: new Types.ObjectId(cred.deviceId) },
          { $set: { lastUsedAt: new Date(Date.now() - 91 * 86_400_000) } },
        );
      await api().post('/api/auth/device-login').send(cred).expect(401);
    });

    it('al registrar un 6.º dispositivo se retira el menos usado', async () => {
      const session = await register(newEmail('muchos'));
      const creds: NonNullable<Session['device']>[] = [];
      for (let i = 0; i < 6; i++) {
        creds.push(
          (await device(session.access_token).expect(201)).body as NonNullable<
            Session['device']
          >,
        );
      }
      await api().post('/api/auth/device-login').send(creds[0]).expect(401);
      await api().post('/api/auth/device-login').send(creds[5]).expect(201);
    });

    it('guarda solo el hash del token del dispositivo', async () => {
      const session = await register(newEmail('hashdev'));
      const cred = (await device(session.access_token).expect(201))
        .body as NonNullable<Session['device']>;
      const stored = await db
        .collection('trusted_devices')
        .findOne({ _id: new Types.ObjectId(cred.deviceId) });
      expect(JSON.stringify(stored)).not.toContain(cred.deviceToken);
    });

    it('al desactivar la huella (DELETE) el token deja de servir', async () => {
      const session = await register(newEmail('quita'));
      const cred = (await device(session.access_token).expect(201))
        .body as NonNullable<Session['device']>;
      await api()
        .delete(`/api/auth/devices/${cred.deviceId}`)
        .set('Authorization', `Bearer ${session.access_token}`)
        .expect(204);
      await api().post('/api/auth/device-login').send(cred).expect(401);
    });

    it('un usuario no puede revocar el dispositivo de otro', async () => {
      const owner = await register(newEmail('dueno'));
      const intruder = await register(newEmail('intruso'));
      const cred = (await device(owner.access_token).expect(201))
        .body as NonNullable<Session['device']>;
      await api()
        .delete(`/api/auth/devices/${cred.deviceId}`)
        .set('Authorization', `Bearer ${intruder.access_token}`)
        .expect(204);
      await api().post('/api/auth/device-login').send(cred).expect(201);
    });

    it('cambiar la contraseña desactiva la huella en todos los dispositivos', async () => {
      const email = newEmail('cambia');
      const session = await register(email);
      const cred = (await device(session.access_token).expect(201))
        .body as NonNullable<Session['device']>;

      await api().post('/api/auth/forgot-password').send({ email }).expect(200);
      await waitForMail();
      await api()
        .post('/api/auth/reset-password')
        .send({ token: tokenFrom(mail.sent[0]), password: 'clave-nueva-99' })
        .expect(200);

      await api().post('/api/auth/device-login').send(cred).expect(401);
    });

    it('datos mal formados responden 400/401, nunca 500', async () => {
      await api()
        .post('/api/auth/device-login')
        .send({ deviceId: 'no-es-un-id', deviceToken: 'x' })
        .expect(400);
      await api()
        .post('/api/auth/device-login')
        .send({
          deviceId: new Types.ObjectId().toString(),
          deviceToken: 'a'.repeat(43),
        })
        .expect(401);
    });
  });
});
