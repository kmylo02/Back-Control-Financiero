import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/app.setup';
import { NotificationsService } from './../src/notifications/notifications.service';
import { MailSender } from './../src/mail/mail.port';

interface Notif {
  _id: string;
  type: string;
  title: string;
  message: string;
  link: string | null;
  read: boolean;
  readAt: string | null;
}
interface Prefs {
  due: boolean;
  overdue: boolean;
  budget: boolean;
  recurring: boolean;
  email: boolean;
  dueDaysBefore: number;
}

// 15 de octubre de 2026, 12:00 en Bogotá.
const NOW = new Date(Date.UTC(2026, 9, 15, 17));

describe('Notificaciones (e2e)', () => {
  let app: INestApplication<App>;
  let db: Connection;
  let service: NotificationsService;
  const runId = new Types.ObjectId().toString();
  const emails: string[] = [];
  let counter = 0;

  const api = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function newUser(): Promise<{ token: string; id: string }> {
    const email = `not-${runId}-${counter++}@e2e.test`;
    emails.push(email);
    const res = await request
      .agent(app.getHttpServer())
      .set('X-Forwarded-For', `10.80.0.${counter}`)
      .post('/api/auth/register')
      .send({ name: 'Avisos E2E', email, password: 'clave-segura-1' })
      .expect(201);
    const body = res.body as { access_token: string; user: { id: string } };
    return { token: body.access_token, id: body.user.id };
  }

  async function bill(token: string, extra: object) {
    await api()
      .post('/api/bill-items')
      .set(auth(token))
      .send({ year: 2026, month: 10, amount: 100, ...extra })
      .expect(201);
  }

  async function list(token: string, query = '') {
    return (
      await api().get(`/api/notifications${query}`).set(auth(token)).expect(200)
    ).body as Notif[];
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get<Connection>(getConnectionToken());
    service = app.get(NotificationsService);
  });

  afterAll(async () => {
    const users = await db
      .collection('users')
      .find({ email: { $in: emails } })
      .toArray();
    const ids = users.map((u) => u._id);
    for (const c of [
      'notifications',
      'notificationPreferences',
      'billitems',
      'expenses',
      'incomes',
      'budgets',
      'categories',
    ]) {
      await db.collection(c).deleteMany({ userId: { $in: ids } });
    }
    await db.collection('users').deleteMany({ _id: { $in: ids } });
    await app.close();
  });

  it('la tarea diaria genera próximos, vencidos y presupuesto, y no duplica al repetirse', async () => {
    const { token } = await newUser();
    await bill(token, { name: 'Luz', dueDay: 17 }); // vence en 2 días
    await bill(token, { name: 'Agua', dueDay: 12 }); // vencido
    await bill(token, { name: 'Lejano', dueDay: 30 }); // todavía no
    await bill(token, { name: 'Pagado', dueDay: 12, paid: true });
    await api()
      .post('/api/budgets')
      .set(auth(token))
      .send({ year: 2026, month: 10, totalLimit: 100 })
      .expect(201);

    await service.runDaily(NOW);
    const first = await list(token);
    const types = first.map((n) => n.type).sort();
    // Presupuesto: 100 pagado sobre límite 100 = excedido.
    expect(types).toEqual(
      ['budget_exceeded', 'payment_due', 'payment_overdue'].sort(),
    );
    expect(first.find((n) => n.type === 'payment_due')!.message).toContain(
      'vence en 2 días',
    );
    expect(first.every((n) => n.link !== null && !n.read)).toBe(true);

    await service.runDaily(NOW);
    expect((await list(token)).length).toBe(first.length);
  });

  it('respeta las preferencias: sin próximos, sin presupuesto y anticipación de 1 día', async () => {
    const { token } = await newUser();
    await bill(token, { name: 'Luz', dueDay: 17 });
    await bill(token, { name: 'Gas', dueDay: 16 });
    const defaults = (
      await api()
        .get('/api/notifications/preferences')
        .set(auth(token))
        .expect(200)
    ).body as Prefs;
    expect(defaults).toEqual({
      due: true,
      overdue: true,
      budget: true,
      recurring: true,
      email: false,
      dueDaysBefore: 3,
    });
    const saved = (
      await api()
        .put('/api/notifications/preferences')
        .set(auth(token))
        .send({ dueDaysBefore: 1 })
        .expect(200)
    ).body as Prefs;
    expect(saved).toEqual({ ...defaults, dueDaysBefore: 1 });

    await service.runDaily(NOW);
    const got = await list(token);
    expect(got.length).toBe(1);
    expect(got[0].message).toContain('Gas');
  });

  it('valida las preferencias', async () => {
    const { token } = await newUser();
    await api()
      .put('/api/notifications/preferences')
      .set(auth(token))
      .send({ dueDaysBefore: 2 })
      .expect(400);
    await api()
      .put('/api/notifications/preferences')
      .set(auth(token))
      .send({ email: 'si' })
      .expect(400);
    await api()
      .put('/api/notifications/preferences')
      .set(auth(token))
      .send({ due: false, overdue: false })
      .expect(200);
    await bill(token, { name: 'Luz', dueDay: 15 });
    await bill(token, { name: 'Agua', dueDay: 10 });
    await service.runDaily(NOW);
    expect(await list(token)).toEqual([]);
  });

  it('lista, cuenta, filtra y marca como leídas', async () => {
    const { token } = await newUser();
    await bill(token, { name: 'Luz', dueDay: 16 });
    await bill(token, { name: 'Agua', dueDay: 10 });
    await service.runDaily(NOW);

    const count = () =>
      api().get('/api/notifications/unread-count').set(auth(token)).expect(200);
    expect((await count()).body).toEqual({ count: 2 });
    const unread = await list(token, '?filter=unread');
    expect(unread.length).toBe(2);
    await api()
      .get('/api/notifications?filter=otro')
      .set(auth(token))
      .expect(400);

    await api()
      .patch(`/api/notifications/${unread[0]._id}/read`)
      .set(auth(token))
      .expect(200);
    expect((await count()).body).toEqual({ count: 1 });
    const one = (await list(token)).find((n) => n._id === unread[0]._id)!;
    expect(one.read).toBe(true);
    expect(one.readAt).not.toBeNull();
    expect((await list(token, '?filter=unread')).length).toBe(1);

    await api()
      .post('/api/notifications/read-all')
      .set(auth(token))
      .expect(200);
    expect((await count()).body).toEqual({ count: 0 });
  });

  it('no deja leer los avisos de otro usuario ni ids inválidos', async () => {
    const a = await newUser();
    const b = await newUser();
    await bill(a.token, { name: 'Luz', dueDay: 16 });
    await service.runDaily(NOW);
    const [n] = await list(a.token);
    await api()
      .patch(`/api/notifications/${n._id}/read`)
      .set(auth(b.token))
      .expect(404);
    await api()
      .patch('/api/notifications/no-es-id/read')
      .set(auth(a.token))
      .expect(404);
    expect(await list(b.token)).toEqual([]);
    expect((await list(a.token))[0].read).toBe(false);
    await api().get('/api/notifications').expect(401);
  });

  it('avisa de los recurrentes generados hoy, una vez al día', async () => {
    const { token, id } = await newUser();
    await db.collection('billitems').insertOne({
      userId: new Types.ObjectId(id),
      name: 'Internet',
      amount: 90,
      dueDay: 28,
      year: 2026,
      month: 10,
      status: 'paid',
      recurringId: new Types.ObjectId(),
      createdAt: NOW,
      updatedAt: NOW,
    });
    await service.runDaily(NOW);
    await service.runDaily(NOW);
    const got = await list(token);
    expect(got.length).toBe(1);
    expect(got[0].type).toBe('recurring_generated');
    expect(got[0].message).toContain('1 pago recurrente');
  });

  it('envía copia por correo solo si está activada, y un fallo del correo no pierde el aviso', async () => {
    const { token } = await newUser();
    const send = jest.spyOn(app.get(MailSender), 'send');
    try {
      await bill(token, { name: 'Luz', dueDay: 16 });
      await service.runDaily(NOW);
      expect(send).not.toHaveBeenCalled();

      await api()
        .put('/api/notifications/preferences')
        .set(auth(token))
        .send({ email: true })
        .expect(200);
      send.mockRejectedValueOnce(new Error('proveedor caído'));
      await bill(token, { name: 'Agua', dueDay: 10 });
      await service.runDaily(NOW);
      expect(send).toHaveBeenCalledTimes(1);
      expect((await list(token)).length).toBe(2);
    } finally {
      send.mockRestore();
    }
  });

  async function spend(token: string, amount: number, limit: number) {
    const cats = (
      await api().get('/api/categories').set(auth(token)).expect(200)
    ).body as { _id: string; type: string }[];
    await api()
      .post('/api/expenses')
      .set(auth(token))
      .send({
        amount,
        description: 'Gasto',
        categoryId: cats.find((c) => c.type === 'expense')!._id,
        date: '2026-10-05',
      })
      .expect(201);
    await api()
      .post('/api/budgets')
      .set(auth(token))
      .send({ year: 2026, month: 10, totalLimit: limit })
      .expect(201);
  }

  it('el presupuesto decide con los montos, no con el porcentaje redondeado', async () => {
    const cases: [number, string[]][] = [
      [796, []], // 79,6 %: redondea a 80 pero aún no llega
      [800, ['budget_warning']], // justo 80 %
      [996, ['budget_warning']], // 99,6 %: redondea a 100 pero no se excedió
      [1000, ['budget_exceeded']],
    ];
    for (const [amount, expected] of cases) {
      const { token } = await newUser();
      await spend(token, amount, 1000);
      await service.runDaily(NOW);
      expect((await list(token)).map((n) => n.type)).toEqual(expected);
    }
  });

  it('lee avisos antiguos sin readAt, link ni dedupeKey', async () => {
    const { token, id } = await newUser();
    const old = await db.collection('notifications').insertOne({
      userId: new Types.ObjectId(id),
      type: 'monthly_summary',
      title: 'Resumen',
      message: 'Antiguo',
      read: false,
      metadata: null,
      createdAt: NOW,
      updatedAt: NOW,
    });
    const [n] = await list(token);
    expect(n.link).toBeNull();
    expect(n.readAt).toBeNull();
    const oldId = String(old.insertedId);
    await api()
      .patch(`/api/notifications/${oldId}/read`)
      .set(auth(token))
      .expect(200);
    await api()
      .patch(`/api/notifications/${oldId}/read`)
      .set(auth(token))
      .expect(200);
    const after = (await list(token))[0];
    expect(after.read).toBe(true);
    expect(after.readAt).not.toBeNull();
  });

  it('la copia por correo no repite el nombre del pago', async () => {
    const { token } = await newUser();
    const send = jest.spyOn(app.get(MailSender), 'send');
    try {
      await api()
        .put('/api/notifications/preferences')
        .set(auth(token))
        .send({ email: true })
        .expect(200);
      await bill(token, { name: 'NOMBRE-SECRETO-DEL-PAGO', dueDay: 16 });
      await service.runDaily(NOW);
      expect(send).toHaveBeenCalledTimes(1);
      const mail = send.mock.calls[0][0];
      expect(mail.html + mail.text + mail.subject).not.toContain(
        'NOMBRE-SECRETO',
      );
    } finally {
      send.mockRestore();
    }
  });

  it('un cuerpo vacío de preferencias no falla', async () => {
    const { token } = await newUser();
    await api()
      .put('/api/notifications/preferences')
      .set(auth(token))
      .send({})
      .expect(200);
  });
});
