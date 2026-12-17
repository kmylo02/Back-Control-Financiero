import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/app.setup';
import { RecurringService } from './../src/recurring/recurring.service';

interface Cat {
  _id: string;
  name: string;
  type: string;
}
interface Rule {
  _id: string;
  name: string;
  amount: number;
  dayOfMonth: number;
  mode: string;
  type: string;
  isActive: boolean;
}
interface Bill {
  name: string;
  amount: number;
  dueDay: number;
  status: string;
  isRecurring: boolean;
}

describe('Recurrentes (e2e)', () => {
  let app: INestApplication<App>;
  let db: Connection;
  let service: RecurringService;
  const runId = new Types.ObjectId().toString();
  const emails: string[] = [];
  let counter = 0;

  const api = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  // 12:00 UTC = 07:00 en Bogotá: el mismo día de calendario.
  const at = (y: number, m: number, d: number) =>
    new Date(Date.UTC(y, m - 1, d, 12));

  async function newUser(): Promise<string> {
    const email = `rec-${runId}-${counter++}@e2e.test`;
    emails.push(email);
    const res = await request
      .agent(app.getHttpServer())
      .set('X-Forwarded-For', `10.60.0.${counter}`)
      .post('/api/auth/register')
      .send({ name: 'Recurrentes E2E', email, password: 'clave-segura-1' })
      .expect(201);
    return (res.body as { access_token: string }).access_token;
  }

  async function categories(token: string) {
    const all = (
      await api().get('/api/categories').set(auth(token)).expect(200)
    ).body as Cat[];
    return {
      expense: all.find((c) => c.name === 'Alimentación')!,
      income: all.find((c) => c.type === 'income')!,
    };
  }

  const rule = (extra: object = {}) => ({
    name: 'Arriendo',
    amount: 1850000,
    dayOfMonth: 5,
    mode: 'auto',
    type: 'expense',
    ...extra,
  });

  const bills = async (token: string, month: number): Promise<Bill[]> =>
    (
      await api()
        .get('/api/bill-items')
        .query({ year: 2026, month })
        .set(auth(token))
        .expect(200)
    ).body as Bill[];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get<Connection>(getConnectionToken());
    service = app.get(RecurringService);
  });

  afterAll(async () => {
    const users = await db
      .collection('users')
      .find({ email: { $in: emails } })
      .toArray();
    const ids = users.map((u) => u._id);
    for (const c of [
      'categories',
      'billitems',
      'recurrings',
      'incomes',
      'expenses',
      'notifications',
    ]) {
      await db.collection(c).deleteMany({ userId: { $in: ids } });
    }
    await db.collection('users').deleteMany({ _id: { $in: ids } });
    await app.close();
  });

  it('crea con categoría válida y rechaza datos inválidos', async () => {
    const token = await newUser();
    const { expense, income } = await categories(token);
    const created = (
      await api()
        .post('/api/recurring')
        .set(auth(token))
        .send(
          rule({
            name: '  Arriendo ',
            categoryId: expense._id,
            dayOfMonth: 31,
          }),
        )
        .expect(201)
    ).body as Rule;
    expect(created.name).toBe('Arriendo');
    expect(created.dayOfMonth).toBe(31);

    const bad = (extra: object) =>
      api()
        .post('/api/recurring')
        .set(auth(token))
        .send(rule({ categoryId: expense._id, ...extra }))
        .expect(400);
    await bad({ dayOfMonth: 32 });
    await bad({ dayOfMonth: 0 });
    await bad({ name: '   ' });
    await bad({ amount: -5 });
    await bad({ mode: 'otro' });
    // Categoría de ingresos en un gasto, y al revés.
    await bad({ categoryId: income._id });
    await api()
      .post('/api/recurring')
      .set(auth(token))
      .send(rule({ type: 'income', categoryId: expense._id }))
      .expect(400);
    await api().get('/api/recurring/no-es-id').set(auth(token)).expect(404);
  });

  it('edita, pausa y no permite borrar; otro usuario no la ve', async () => {
    const token = await newUser();
    const other = await newUser();
    const { expense } = await categories(token);
    const created = (
      await api()
        .post('/api/recurring')
        .set(auth(token))
        .send(rule({ categoryId: expense._id }))
        .expect(201)
    ).body as Rule;

    const edited = (
      await api()
        .put(`/api/recurring/${created._id}`)
        .set(auth(token))
        .send(
          rule({ categoryId: expense._id, amount: 2000000, dayOfMonth: 10 }),
        )
        .expect(200)
    ).body as Rule;
    expect(edited.amount).toBe(2000000);
    expect(edited.dayOfMonth).toBe(10);

    const paused = (
      await api()
        .patch(`/api/recurring/${created._id}/status`)
        .set(auth(token))
        .send({ isActive: false })
        .expect(200)
    ).body as Rule;
    expect(paused.isActive).toBe(false);
    await api()
      .patch(`/api/recurring/${created._id}/status`)
      .set(auth(token))
      .send({ isActive: 'no' })
      .expect(400);

    await api()
      .delete(`/api/recurring/${created._id}`)
      .set(auth(token))
      .expect(405);
    await api()
      .put(`/api/recurring/${created._id}`)
      .set(auth(other))
      .send(rule({ categoryId: expense._id }))
      .expect(404);
    await api()
      .patch(`/api/recurring/${created._id}/status`)
      .set(auth(other))
      .send({ isActive: true })
      .expect(404);
  });

  it('la tarea diaria genera el pago en la agenda una sola vez por mes', async () => {
    const token = await newUser();
    const { expense } = await categories(token);
    await api()
      .post('/api/recurring')
      .set(auth(token))
      .send(rule({ categoryId: expense._id, dayOfMonth: 20 }))
      .expect(201);

    // Antes del día 20 no genera nada.
    await service.runDaily(at(2026, 10, 19));
    expect(await bills(token, 10)).toHaveLength(0);

    await service.runDaily(at(2026, 10, 20));
    await service.runDaily(at(2026, 10, 20));
    await service.runDaily(at(2026, 10, 25));
    const list = await bills(token, 10);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      name: 'Arriendo',
      amount: 1850000,
      dueDay: 20,
      status: 'pending',
      isRecurring: true,
    });

    // El mes siguiente genera otra.
    await service.runDaily(at(2026, 11, 20));
    expect(await bills(token, 11)).toHaveLength(1);
  });

  it('el día 31 cae el último día de los meses cortos y no desborda', async () => {
    const token = await newUser();
    const { expense } = await categories(token);
    await api()
      .post('/api/recurring')
      .set(auth(token))
      .send(rule({ categoryId: expense._id, dayOfMonth: 31 }))
      .expect(201);
    await service.runDaily(at(2026, 11, 29));
    expect(await bills(token, 11)).toHaveLength(0);
    await service.runDaily(at(2026, 11, 30));
    const nov = await bills(token, 11);
    expect(nov).toHaveLength(1);
    expect(nov[0].dueDay).toBe(30);
  });

  it('una regla pausada no genera nada', async () => {
    const token = await newUser();
    const { expense } = await categories(token);
    const created = (
      await api()
        .post('/api/recurring')
        .set(auth(token))
        .send(rule({ categoryId: expense._id, dayOfMonth: 1, isActive: false }))
        .expect(201)
    ).body as Rule;
    await service.runDaily(at(2026, 10, 15));
    expect(await bills(token, 10)).toHaveLength(0);

    await api()
      .patch(`/api/recurring/${created._id}/status`)
      .set(auth(token))
      .send({ isActive: true })
      .expect(200);
    await service.runDaily(at(2026, 10, 15));
    expect(await bills(token, 10)).toHaveLength(1);
  });

  it('editar la regla no modifica los pagos ya generados', async () => {
    const token = await newUser();
    const { expense } = await categories(token);
    const created = (
      await api()
        .post('/api/recurring')
        .set(auth(token))
        .send(rule({ categoryId: expense._id, dayOfMonth: 3 }))
        .expect(201)
    ).body as Rule;
    await service.runDaily(at(2026, 10, 3));
    await api()
      .put(`/api/recurring/${created._id}`)
      .set(auth(token))
      .send(rule({ categoryId: expense._id, amount: 999, dayOfMonth: 3 }))
      .expect(200);
    expect((await bills(token, 10))[0].amount).toBe(1850000);
    await service.runDaily(at(2026, 11, 3));
    expect((await bills(token, 11))[0].amount).toBe(999);
  });

  it('manual avisa una sola vez; los ingresos automáticos se registran', async () => {
    const token = await newUser();
    const { expense, income } = await categories(token);
    await api()
      .post('/api/recurring')
      .set(auth(token))
      .send(
        rule({
          name: 'Cuota',
          mode: 'manual',
          categoryId: expense._id,
          dayOfMonth: 2,
        }),
      )
      .expect(201);
    await api()
      .post('/api/recurring')
      .set(auth(token))
      .send(
        rule({
          name: 'Salario',
          type: 'income',
          categoryId: income._id,
          dayOfMonth: 2,
          amount: 3000000,
        }),
      )
      .expect(201);

    await service.runDaily(at(2026, 10, 2));
    await service.runDaily(at(2026, 10, 2));
    expect(await bills(token, 10)).toHaveLength(0); // lo manual no entra solo a la agenda

    const notes = (
      await api().get('/api/notifications').set(auth(token)).expect(200)
    ).body as { type: string }[];
    expect(notes.filter((n) => n.type === 'recurring_pending')).toHaveLength(1);

    const incomes = (
      await api()
        .get('/api/incomes')
        .query({ year: 2026, month: 10 })
        .set(auth(token))
        .expect(200)
    ).body as { description: string; amount: number }[];
    expect(incomes).toHaveLength(1);
    expect(incomes[0]).toMatchObject({
      description: 'Salario',
      amount: 3000000,
    });

    // Confirmar lo manual lo registra una vez con el monto ajustado.
    const rules = (
      await api().get('/api/recurring').set(auth(token)).expect(200)
    ).body as Rule[];
    const manual = rules.find((r) => r.name === 'Cuota')!;
    const pending = (
      await api().get('/api/recurring/pending').set(auth(token)).expect(200)
    ).body as Rule[];
    expect(pending.map((r) => r.name)).toContain('Cuota');
    await api()
      .post(`/api/recurring/${manual._id}/activate`)
      .set(auth(token))
      .send({ amount: 123 })
      .expect(201);
    await api()
      .post(`/api/recurring/${manual._id}/activate`)
      .set(auth(token))
      .send({})
      .expect(400);
  });

  it('"Repetir cada mes" en la agenda crea la regla y no duplica el mes siguiente', async () => {
    const token = await newUser();
    const { expense } = await categories(token);
    await api()
      .post('/api/bill-items')
      .set(auth(token))
      .send({
        name: 'Internet',
        amount: 90000,
        dueDay: 15,
        year: 2026,
        month: 10,
        categoryId: expense._id,
        isRecurring: true,
      })
      .expect(201);
    const rules = (
      await api().get('/api/recurring').set(auth(token)).expect(200)
    ).body as Rule[];
    expect(rules).toHaveLength(1);
    expect(rules[0]).toMatchObject({
      name: 'Internet',
      mode: 'auto',
      dayOfMonth: 15,
    });

    // La tarea del mismo mes no repite el pago; el siguiente mes sí lo genera, una vez.
    await service.runDaily(at(2026, 10, 15));
    expect(await bills(token, 10)).toHaveLength(1);
    await service.runDaily(at(2026, 11, 15));
    expect(await bills(token, 11)).toHaveLength(1);

    // "Traer recurrentes" tampoco duplica lo que ya generó la regla.
    await api()
      .post('/api/bill-items/bring-recurring')
      .set(auth(token))
      .send({ year: 2026, month: 11 })
      .expect(201);
    expect(await bills(token, 11)).toHaveLength(1);
  });
});
