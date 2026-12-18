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
}
interface SalaryBody {
  year: number;
  month: number;
  periodIndex: number;
  amount: number;
}
interface BillBody {
  _id: string;
  periodOverride?: number;
}

describe('Periodos de pago y sueldos (e2e)', () => {
  let app: INestApplication<App>;
  let db: Connection;
  const runId = new Types.ObjectId().toString();
  const password = 'clave-de-prueba-123';
  const emails = [`period-a-${runId}@e2e.test`, `period-b-${runId}@e2e.test`];
  let tokenA: string;
  let tokenB: string;

  const http = () => request(app.getHttpServer());
  const A = () => ({ Authorization: `Bearer ${tokenA}` });
  const B = () => ({ Authorization: `Bearer ${tokenB}` });
  const setPay = (body: Record<string, unknown>, headers = A()): request.Test =>
    http().patch('/api/me/preferences').set(headers).send(body);
  const monthly = () =>
    setPay({ payFrequency: 'monthly', payDays: [1], defaultSalaries: [] });
  const biweekly = () =>
    setPay({
      payFrequency: 'biweekly',
      payDays: [15, 30],
      defaultSalaries: [],
    });

  async function login(email: string): Promise<string> {
    const res = await http()
      .post('/api/auth/login')
      .send({ email, password })
      .expect(201);
    return (res.body as LoginBody).access_token;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get<Connection>(getConnectionToken());

    const hash = await bcrypt.hash(password, 10);
    for (const email of emails) {
      await db.collection('users').insertOne({
        name: 'Usuario E2E',
        email,
        password: hash,
        currency: 'COP',
        isActive: true,
      });
    }
    tokenA = await login(emails[0]);
    tokenB = await login(emails[1]);
  });

  afterAll(async () => {
    const users = await db
      .collection('users')
      .find({ email: { $in: emails } })
      .toArray();
    const ids = users.map((u) => u._id);
    await db.collection('billitems').deleteMany({ userId: { $in: ids } });
    await db.collection('periodsalaries').deleteMany({ userId: { $in: ids } });
    await db.collection('categories').deleteMany({ userId: { $in: ids } });
    await db.collection('users').deleteMany({ _id: { $in: ids } });
    await app.close();
  });

  describe('configuración de cobro en /api/me/preferences', () => {
    it('una cuenta sin configurar es mensual, día 1, sin sueldo', async () => {
      const res = await http().get('/api/me/preferences').set(A()).expect(200);
      expect(res.body).toMatchObject({
        payFrequency: 'monthly',
        payDays: [1],
        defaultSalaries: [],
      });
    });

    it('guarda quincenal con dos días y lo devuelve en lecturas posteriores', async () => {
      await biweekly().expect(200);
      const res = await http().get('/api/me/preferences').set(A()).expect(200);
      expect(res.body).toMatchObject({
        payFrequency: 'biweekly',
        payDays: [15, 30],
      });
    });

    it.each([
      [
        'quincenal con un solo día',
        { payFrequency: 'biweekly', payDays: [15] },
      ],
      [
        'quincenal desordenado',
        { payFrequency: 'biweekly', payDays: [30, 15] },
      ],
      [
        'quincenal con días repetidos',
        { payFrequency: 'biweekly', payDays: [15, 15] },
      ],
      ['mensual con dos días', { payFrequency: 'monthly', payDays: [1, 15] }],
      ['día 32', { payFrequency: 'monthly', payDays: [32] }],
      ['día 0', { payFrequency: 'monthly', payDays: [0] }],
      ['día decimal', { payFrequency: 'monthly', payDays: [1.5] }],
      ['frecuencia desconocida', { payFrequency: 'weekly', payDays: [1] }],
      ['solo la frecuencia', { payFrequency: 'biweekly' }],
      ['solo los días', { payDays: [15, 30] }],
      ['frecuencia nula', { payFrequency: null, payDays: [1] }],
    ])('rechaza %s con 400 sin cambiar lo guardado', async (_name, body) => {
      await biweekly().expect(200);
      await setPay(body).expect(400);
      const res = await http().get('/api/me/preferences').set(A()).expect(200);
      expect(res.body).toMatchObject({
        payFrequency: 'biweekly',
        payDays: [15, 30],
      });
    });

    it('sueldos por defecto: uno por periodo, o ninguno', async () => {
      await biweekly().expect(200);
      await setPay({ defaultSalaries: [1000000, 2000000] }).expect(200);
      await setPay({ defaultSalaries: [1000000] }).expect(400);
      await setPay({ defaultSalaries: [1, 2, 3] }).expect(400);
      await setPay({ defaultSalaries: [0, 5] }).expect(400);
      await setPay({ defaultSalaries: [-5, 5] }).expect(400);
      await setPay({ defaultSalaries: ['x', 5] }).expect(400);
      const res = await http().get('/api/me/preferences').set(A()).expect(200);
      expect(
        (res.body as { defaultSalaries: number[] }).defaultSalaries,
      ).toEqual([1000000, 2000000]);
    });

    it('pasar a mensual descarta el sueldo del segundo periodo', async () => {
      await biweekly().expect(200);
      await setPay({ defaultSalaries: [1000000, 2000000] }).expect(200);
      const res = await setPay({
        payFrequency: 'monthly',
        payDays: [5],
      }).expect(200);
      expect(res.body).toMatchObject({
        payFrequency: 'monthly',
        payDays: [5],
        defaultSalaries: [1000000],
      });
    });

    it('la configuración de un usuario no afecta a otro', async () => {
      await biweekly().expect(200);
      const res = await http().get('/api/me/preferences').set(B()).expect(200);
      expect(res.body).toMatchObject({ payFrequency: 'monthly' });
    });
  });

  describe('periodo manual en los pagos de agenda', () => {
    const bill = (extra: Record<string, unknown> = {}) => ({
      name: 'Arriendo',
      amount: 900000,
      dueDay: 5,
      year: 2026,
      month: 10,
      ...extra,
    });

    it('en quincenal guarda el periodo manual y se puede quitar con null', async () => {
      await biweekly().expect(200);
      const created = await http()
        .post('/api/bill-items')
        .set(A())
        .send(bill({ periodOverride: 2 }))
        .expect(201);
      const id = (created.body as BillBody)._id;
      expect((created.body as BillBody).periodOverride).toBe(2);

      const cleared = await http()
        .put(`/api/bill-items/${id}`)
        .set(A())
        .send(bill({ periodOverride: null }))
        .expect(200);
      expect((cleared.body as BillBody).periodOverride).toBeUndefined();
    });

    it('omitir el periodo al editar conserva el manual', async () => {
      await biweekly().expect(200);
      const created = await http()
        .post('/api/bill-items')
        .set(A())
        .send(bill({ periodOverride: 1, dueDay: 28 }))
        .expect(201);
      const id = (created.body as BillBody)._id;
      const edited = await http()
        .put(`/api/bill-items/${id}`)
        .set(A())
        .send(bill({ dueDay: 28, amount: 1 }))
        .expect(200);
      expect((edited.body as BillBody).periodOverride).toBe(1);
    });

    it('sin periodo manual el pago queda sin el campo (automático)', async () => {
      const res = await http()
        .post('/api/bill-items')
        .set(A())
        .send(bill())
        .expect(201);
      expect((res.body as BillBody).periodOverride).toBeUndefined();
    });

    it('en mensual no acepta el periodo 2', async () => {
      await monthly().expect(200);
      await http()
        .post('/api/bill-items')
        .set(A())
        .send(bill({ periodOverride: 2 }))
        .expect(400);
    });

    it('un pago fijado al sueldo 2 se sigue pudiendo editar tras pasar a mensual', async () => {
      await biweekly().expect(200);
      const created = await http()
        .post('/api/bill-items')
        .set(A())
        .send(bill({ periodOverride: 2, dueDay: 3 }))
        .expect(201);
      const id = (created.body as BillBody)._id;
      await monthly().expect(200);
      // Reenviar el mismo periodo guardado no falla ni se pierde...
      const same = await http()
        .put(`/api/bill-items/${id}`)
        .set(A())
        .send(bill({ periodOverride: 2, dueDay: 3, amount: 5 }))
        .expect(200);
      expect((same.body as BillBody).periodOverride).toBe(2);
      // ...pero no se puede fijar el sueldo 2 en un pago nuevo.
      await http()
        .post('/api/bill-items')
        .set(A())
        .send(bill({ periodOverride: 2 }))
        .expect(400);
    });

    it.each([3, 0, '2', true])('rechaza el periodo %p con 400', async (v) => {
      await biweekly().expect(200);
      await http()
        .post('/api/bill-items')
        .set(A())
        .send(bill({ periodOverride: v }))
        .expect(400);
    });
  });

  describe('sueldos por periodo /api/period-salaries', () => {
    const key = { year: 2026, month: 10 };

    it('exige token', async () => {
      await http().get('/api/period-salaries').expect(401);
      await http()
        .put('/api/period-salaries')
        .send({ ...key, periodIndex: 1, amount: 1 })
        .expect(401);
      await http()
        .delete('/api/period-salaries?year=2026&month=10&periodIndex=1')
        .expect(401);
    });

    it('crea, reemplaza (sin duplicar) y lista el sueldo del periodo', async () => {
      await biweekly().expect(200);
      await http()
        .put('/api/period-salaries')
        .set(A())
        .send({ ...key, periodIndex: 1, amount: 1500000 })
        .expect(200);
      await http()
        .put('/api/period-salaries')
        .set(A())
        .send({ ...key, periodIndex: 1, amount: 1800000 })
        .expect(200);
      await http()
        .put('/api/period-salaries')
        .set(A())
        .send({ ...key, periodIndex: 2, amount: 2000000 })
        .expect(200);

      const res = await http()
        .get('/api/period-salaries?year=2026&month=10')
        .set(A())
        .expect(200);
      expect(res.body as SalaryBody[]).toEqual([
        { ...key, periodIndex: 1, amount: 1800000 },
        { ...key, periodIndex: 2, amount: 2000000 },
      ]);
    });

    it('dos peticiones simultáneas dejan un solo registro', async () => {
      await biweekly().expect(200);
      const k = { year: 2026, month: 11 };
      await Promise.all(
        [100, 200, 300].map((amount) =>
          http()
            .put('/api/period-salaries')
            .set(A())
            .send({ ...k, periodIndex: 1, amount })
            .expect(200),
        ),
      );
      const res = await http()
        .get('/api/period-salaries?year=2026&month=11')
        .set(A())
        .expect(200);
      expect((res.body as SalaryBody[]).length).toBe(1);
    });

    it('quita el sueldo (idempotente)', async () => {
      await biweekly().expect(200);
      await http()
        .put('/api/period-salaries')
        .set(A())
        .send({ year: 2026, month: 12, periodIndex: 1, amount: 5 })
        .expect(200);
      const del = '/api/period-salaries?year=2026&month=12&periodIndex=1';
      await http().delete(del).set(A()).expect(204);
      await http().delete(del).set(A()).expect(204);
      const res = await http()
        .get('/api/period-salaries?year=2026&month=12')
        .set(A())
        .expect(200);
      expect(res.body).toEqual([]);
    });

    it('un usuario no ve ni borra los sueldos de otro', async () => {
      await biweekly().expect(200);
      await http()
        .put('/api/period-salaries')
        .set(A())
        .send({ year: 2027, month: 1, periodIndex: 1, amount: 777 })
        .expect(200);
      const other = await http()
        .get('/api/period-salaries?year=2027&month=1')
        .set(B())
        .expect(200);
      expect(other.body).toEqual([]);
      await http()
        .delete('/api/period-salaries?year=2027&month=1&periodIndex=1')
        .set(B())
        .expect(204);
      const mine = await http()
        .get('/api/period-salaries?year=2027&month=1')
        .set(A())
        .expect(200);
      expect((mine.body as SalaryBody[]).length).toBe(1);
    });

    it('tras pasar a mensual no devuelve el sueldo del segundo periodo', async () => {
      await biweekly().expect(200);
      const k = { year: 2027, month: 3 };
      await http()
        .put('/api/period-salaries')
        .set(A())
        .send({ ...k, periodIndex: 1, amount: 10 })
        .expect(200);
      await http()
        .put('/api/period-salaries')
        .set(A())
        .send({ ...k, periodIndex: 2, amount: 20 })
        .expect(200);
      await monthly().expect(200);
      const res = await http()
        .get('/api/period-salaries?year=2027&month=3')
        .set(A())
        .expect(200);
      expect(res.body as SalaryBody[]).toEqual([
        { ...k, periodIndex: 1, amount: 10 },
      ]);
      // Si vuelve a quincenal, el sueldo guardado reaparece.
      await biweekly().expect(200);
      const back = await http()
        .get('/api/period-salaries?year=2027&month=3')
        .set(A())
        .expect(200);
      expect((back.body as SalaryBody[]).length).toBe(2);
    });

    it('en mensual no hay segundo sueldo', async () => {
      await monthly().expect(200);
      await http()
        .put('/api/period-salaries')
        .set(A())
        .send({ ...key, periodIndex: 2, amount: 5 })
        .expect(400);
    });

    it.each([
      ['monto cero', { ...key, periodIndex: 1, amount: 0 }],
      ['monto negativo', { ...key, periodIndex: 1, amount: -5 }],
      ['monto enorme', { ...key, periodIndex: 1, amount: 1e13 }],
      ['monto texto', { ...key, periodIndex: 1, amount: '5' }],
      ['periodo 3', { ...key, periodIndex: 3, amount: 5 }],
      ['mes 13', { year: 2026, month: 13, periodIndex: 1, amount: 5 }],
      ['año 1999', { year: 1999, month: 1, periodIndex: 1, amount: 5 }],
      ['sin monto', { ...key, periodIndex: 1 }],
    ])('rechaza %s con 400', async (_name, body) => {
      await biweekly().expect(200);
      await http().put('/api/period-salaries').set(A()).send(body).expect(400);
    });

    it('ignora un userId enviado en el cuerpo (el dueño sale del token)', async () => {
      await biweekly().expect(200);
      const victim = await db.collection('users').findOne({ email: emails[1] });
      await http()
        .put('/api/period-salaries')
        .set(A())
        .send({
          year: 2027,
          month: 2,
          periodIndex: 1,
          amount: 5,
          userId: String(victim?._id),
        })
        .expect(200);
      const theirs = await http()
        .get('/api/period-salaries?year=2027&month=2')
        .set(B())
        .expect(200);
      expect(theirs.body).toEqual([]);
    });

    it('la consulta de borrado valida sus parámetros', async () => {
      await http()
        .delete('/api/period-salaries?year=2026&month=10')
        .set(A())
        .expect(400);
      await http()
        .delete('/api/period-salaries?year=2026&month=10&periodIndex=9')
        .set(A())
        .expect(400);
    });
  });
});
