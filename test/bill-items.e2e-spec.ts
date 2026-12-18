import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/app.setup';

interface Cat {
  _id: string;
  name: string;
  type: string;
}
interface Bill {
  _id: string;
  name: string;
  amount: number;
  dueDay: number;
  year: number;
  month: number;
  status: 'pending' | 'paid';
  paidAt?: string | null;
  isRecurring: boolean;
  categoryId?: { _id: string; name: string } | string;
}

describe('Agenda de pagos (e2e)', () => {
  let app: INestApplication<App>;
  let db: Connection;
  const runId = new Types.ObjectId().toString();
  const emails: string[] = [];
  let counter = 0;

  const api = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function newUser(): Promise<string> {
    const email = `bill-${runId}-${counter++}@e2e.test`;
    emails.push(email);
    const res = await request
      .agent(app.getHttpServer())
      .set('X-Forwarded-For', `10.50.0.${counter}`)
      .post('/api/auth/register')
      .send({ name: 'Agenda E2E', email, password: 'clave-segura-1' })
      .expect(201);
    return (res.body as { access_token: string }).access_token;
  }

  const cats = async (token: string): Promise<Cat[]> =>
    (await api().get('/api/categories').set(auth(token)).expect(200))
      .body as Cat[];

  const body = (extra: object = {}) => ({
    name: 'Arriendo',
    amount: 1850000,
    dueDay: 5,
    year: 2026,
    month: 10,
    ...extra,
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
    const users = await db
      .collection('users')
      .find({ email: { $in: emails } })
      .toArray();
    const ids = users.map((u) => u._id);
    for (const c of ['categories', 'billitems']) {
      await db.collection(c).deleteMany({ userId: { $in: ids } });
    }
    await db.collection('users').deleteMany({ _id: { $in: ids } });
    await app.close();
  });

  it('crea, lista por mes, edita y elimina un pago', async () => {
    const token = await newUser();
    const cat = (await cats(token)).find((c) => c.name === 'Alimentación')!;
    const created = (
      await api()
        .post('/api/bill-items')
        .set(auth(token))
        .send(body({ name: '  Mercado  ', categoryId: cat._id }))
        .expect(201)
    ).body as Bill;
    expect(created.name).toBe('Mercado');
    expect(created.status).toBe('pending');

    const list = (
      await api()
        .get('/api/bill-items?year=2026&month=10')
        .set(auth(token))
        .expect(200)
    ).body as Bill[];
    expect(list.map((b) => b._id)).toEqual([created._id]);
    expect(
      (await api().get('/api/bill-items?year=2026&month=9').set(auth(token)))
        .body,
    ).toEqual([]);

    const edited = (
      await api()
        .put(`/api/bill-items/${created._id}`)
        .set(auth(token))
        .send(body({ name: 'Mercado del mes', amount: 900000 }))
        .expect(200)
    ).body as Bill;
    expect(edited.name).toBe('Mercado del mes');
    expect(edited.amount).toBe(900000);

    await api()
      .delete(`/api/bill-items/${created._id}`)
      .set(auth(token))
      .expect(200);
    await api()
      .delete(`/api/bill-items/${created._id}`)
      .set(auth(token))
      .expect(404);
  });

  it('"Ya está pagado" al crear y marcar/deshacer es idempotente', async () => {
    const token = await newUser();
    const paid = (
      await api()
        .post('/api/bill-items')
        .set(auth(token))
        .send(body({ paid: true }))
        .expect(201)
    ).body as Bill;
    expect(paid.status).toBe('paid');
    expect(paid.paidAt).toBeTruthy();

    const bill = (
      await api().post('/api/bill-items').set(auth(token)).send(body())
    ).body as Bill;
    for (let i = 0; i < 2; i++) {
      const res = (
        await api()
          .patch(`/api/bill-items/${bill._id}/paid`)
          .set(auth(token))
          .send({ paid: true })
          .expect(200)
      ).body as Bill;
      expect(res.status).toBe('paid');
    }
    const undone = (
      await api()
        .patch(`/api/bill-items/${bill._id}/paid`)
        .set(auth(token))
        .send({ paid: false })
        .expect(200)
    ).body as Bill;
    expect(undone.status).toBe('pending');
    expect(undone.paidAt ?? null).toBeNull();

    await api()
      .patch(`/api/bill-items/${bill._id}/paid`)
      .set(auth(token))
      .send({ paid: 'si' })
      .expect(400);
    // El toggle anterior sigue funcionando.
    const toggled = (
      await api()
        .patch(`/api/bill-items/${bill._id}/toggle`)
        .set(auth(token))
        .expect(200)
    ).body as Bill;
    expect(toggled.status).toBe('paid');
  });

  it('valida nombre, monto, día, mes, notas y categoría', async () => {
    const token = await newUser();
    const all = await cats(token);
    const post = (extra: object) =>
      api().post('/api/bill-items').set(auth(token)).send(body(extra));

    await post({ name: '   ' }).expect(400);
    await post({ name: 'x'.repeat(121) }).expect(400);
    await post({ amount: 0 }).expect(400);
    await post({ amount: -5 }).expect(400);
    await post({ amount: '100' }).expect(400);
    await post({ dueDay: 0 }).expect(400);
    await post({ dueDay: 32 }).expect(400);
    await post({ dueDay: 2.5 }).expect(400);
    await post({ month: 13 }).expect(400);
    await post({ year: 1999 }).expect(400);
    await post({ notes: null }).expect(400);
    await post({ categoryId: 'no-es-id' }).expect(400);
    // El día 31 no existe en abril ni el 30 en febrero.
    const april = (await post({ month: 4, dueDay: 31 }).expect(400)).body as {
      message: string;
    };
    expect(april.message).toContain('no tiene día 31');
    await post({ month: 2, dueDay: 30 }).expect(400);
    await post({ month: 2, dueDay: 28 }).expect(201);

    // Categoría de ingresos no sirve para un pago; la inactiva tampoco.
    const income = all.find((c) => c.type === 'income')!;
    await post({ categoryId: income._id }).expect(400);
    const good = all.find((c) => c.name === 'Alimentación')!;
    await api()
      .patch(`/api/categories/${good._id}/status`)
      .set(auth(token))
      .send({ isActive: false })
      .expect(200);
    const inactive = (await post({ categoryId: good._id }).expect(400))
      .body as { message: string };
    expect(inactive.message).toContain('inactiva');
  });

  it('un pago conserva su categoría inactiva al editarlo', async () => {
    const token = await newUser();
    const all = await cats(token);
    const cat = all.find((c) => c.name === 'Alimentación')!;
    const bill = (
      await api()
        .post('/api/bill-items')
        .set(auth(token))
        .send(body({ categoryId: cat._id }))
        .expect(201)
    ).body as Bill;
    await api()
      .patch(`/api/categories/${cat._id}/status`)
      .set(auth(token))
      .send({ isActive: false })
      .expect(200);
    await api()
      .put(`/api/bill-items/${bill._id}`)
      .set(auth(token))
      .send(body({ name: 'Mercado', categoryId: cat._id }))
      .expect(200);
  });

  it('aísla por usuario: id ajeno 404, id inválido 404, sin token 401', async () => {
    const a = await newUser();
    const b = await newUser();
    const bill = (await api().post('/api/bill-items').set(auth(a)).send(body()))
      .body as Bill;
    await api()
      .put(`/api/bill-items/${bill._id}`)
      .set(auth(b))
      .send(body())
      .expect(404);
    await api()
      .patch(`/api/bill-items/${bill._id}/paid`)
      .set(auth(b))
      .send({ paid: true })
      .expect(404);
    await api()
      .patch(`/api/bill-items/${bill._id}/toggle`)
      .set(auth(b))
      .expect(404);
    await api().delete(`/api/bill-items/${bill._id}`).set(auth(b)).expect(404);
    await api().delete('/api/bill-items/no-es-un-id').set(auth(a)).expect(404);
    expect(
      (
        await api()
          .get('/api/bill-items?year=2026&month=10')
          .set(auth(b))
          .expect(200)
      ).body,
    ).toEqual([]);
    await api()
      .get('/api/bill-items?year=abc&month=10')
      .set(auth(a))
      .expect(400);
    await api().get('/api/bill-items').expect(401);
    // Categoría de otro usuario.
    const foreign = (await cats(b))[0];
    await api()
      .post('/api/bill-items')
      .set(auth(a))
      .send(body({ categoryId: foreign._id }))
      .expect(400);
  });

  it('"Traer recurrentes" copia los del mes anterior sin duplicar', async () => {
    const token = await newUser();
    const post = (extra: object) =>
      api().post('/api/bill-items').set(auth(token)).send(body(extra));
    await post({ name: 'Arriendo', isRecurring: true, paid: true }).expect(201);
    await post({ name: 'Internet', dueDay: 15, isRecurring: true }).expect(201);
    await post({ name: 'Compra suelta', dueDay: 20 }).expect(201);
    // Un recurrente del día 31 cae el último día del mes más corto.
    await post({
      name: 'Seguro',
      dueDay: 31,
      month: 10,
      isRecurring: true,
    }).expect(201);

    const bring = async (year: number, month: number) =>
      (
        await api()
          .post('/api/bill-items/bring-recurring')
          .set(auth(token))
          .send({ year, month })
          .expect(201)
      ).body as { copied: number };

    expect((await bring(2026, 11)).copied).toBe(3);
    const nov = (
      await api()
        .get('/api/bill-items?year=2026&month=11')
        .set(auth(token))
        .expect(200)
    ).body as Bill[];
    expect(nov.map((b) => b.name).sort()).toEqual([
      'Arriendo',
      'Internet',
      'Seguro',
    ]);
    // Llegan pendientes aunque el original estuviera pagado.
    expect(nov.every((b) => b.status === 'pending')).toBe(true);
    expect(nov.find((b) => b.name === 'Seguro')!.dueDay).toBe(30);
    // Repetir no duplica.
    expect((await bring(2026, 11)).copied).toBe(0);
    await api()
      .post('/api/bill-items/bring-recurring')
      .set(auth(token))
      .send({ year: 2026, month: 13 })
      .expect(400);
  });

  it('dos "Traer recurrentes" simultáneos no duplican pagos', async () => {
    const token = await newUser();
    for (const name of ['Arriendo', 'Internet', 'Gimnasio']) {
      await api()
        .post('/api/bill-items')
        .set(auth(token))
        .send(body({ name, isRecurring: true }))
        .expect(201);
    }
    const bring = () =>
      api()
        .post('/api/bill-items/bring-recurring')
        .set(auth(token))
        .send({ year: 2026, month: 11 });
    const results = await Promise.all([bring(), bring(), bring()]);
    results.forEach((r) => expect(r.status).toBe(201));
    const nov = (
      await api()
        .get('/api/bill-items?year=2026&month=11')
        .set(auth(token))
        .expect(200)
    ).body as Bill[];
    expect(nov).toHaveLength(3);
    const copied = results.reduce(
      (n, r) => n + (r.body as { copied: number }).copied,
      0,
    );
    expect(copied).toBe(3);
  });

  it('el día 31 vuelve al 31 en los meses que lo tienen', async () => {
    const token = await newUser();
    await api()
      .post('/api/bill-items')
      .set(auth(token))
      .send(body({ name: 'Seguro', dueDay: 31, month: 1, isRecurring: true }))
      .expect(201);
    const bring = (month: number) =>
      api()
        .post('/api/bill-items/bring-recurring')
        .set(auth(token))
        .send({ year: 2026, month })
        .expect(201);
    const dueDay = async (month: number) =>
      (
        (
          await api()
            .get(`/api/bill-items?year=2026&month=${month}`)
            .set(auth(token))
            .expect(200)
        ).body as Bill[]
      )[0].dueDay;
    await bring(2);
    await bring(3);
    expect(await dueDay(2)).toBe(28);
    expect(await dueDay(3)).toBe(31);
  });

  it('se puede quitar la categoría de un pago al editarlo', async () => {
    const token = await newUser();
    const cat = (await cats(token)).find((c) => c.name === 'Alimentación')!;
    const bill = (
      await api()
        .post('/api/bill-items')
        .set(auth(token))
        .send(body({ categoryId: cat._id }))
        .expect(201)
    ).body as Bill;
    // Omitir el campo conserva la categoría; null la quita.
    const kept = (
      await api()
        .put(`/api/bill-items/${bill._id}`)
        .set(auth(token))
        .send(body())
        .expect(200)
    ).body as Bill;
    expect(kept.categoryId).toBeTruthy();
    const cleared = (
      await api()
        .put(`/api/bill-items/${bill._id}`)
        .set(auth(token))
        .send(body({ categoryId: null }))
        .expect(200)
    ).body as Bill;
    expect(cleared.categoryId ?? null).toBeNull();
    await api()
      .post('/api/bill-items')
      .set(auth(token))
      .send(body({ categoryId: null }))
      .expect(201);
  });
});
