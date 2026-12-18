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
interface Movement {
  _id: string;
  amount: number;
  description: string;
  notes: string;
  date: string;
  categoryId: { _id: string; name: string } | string;
}

const KINDS = [
  {
    path: 'expenses',
    other: 'income',
    label: 'gasto',
    defaultCat: 'Alimentación',
  },
  {
    path: 'incomes',
    other: 'expense',
    label: 'ingreso',
    defaultCat: 'Salario',
  },
] as const;

describe('Gastos e ingresos (e2e)', () => {
  let app: INestApplication<App>;
  let db: Connection;
  const runId = new Types.ObjectId().toString();
  const emails: string[] = [];
  let counter = 0;

  const api = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function newUser(): Promise<{ token: string; userId: string }> {
    const email = `mov-${runId}-${counter++}@e2e.test`;
    emails.push(email);
    const res = await request
      .agent(app.getHttpServer())
      .set('X-Forwarded-For', `10.40.0.${counter}`)
      .post('/api/auth/register')
      .send({ name: 'Mov E2E', email, password: 'clave-segura-1' })
      .expect(201);
    const body = res.body as { access_token: string; user: { id: string } };
    return { token: body.access_token, userId: body.user.id };
  }

  const cats = async (token: string): Promise<Cat[]> =>
    (await api().get('/api/categories').set(auth(token)).expect(200))
      .body as Cat[];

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
    for (const c of ['categories', 'expenses', 'incomes']) {
      await db.collection(c).deleteMany({ userId: { $in: ids } });
    }
    await db.collection('users').deleteMany({ _id: { $in: ids } });
    await app.close();
  });

  describe.each(KINDS)('/api/$path', ({ path, other, label, defaultCat }) => {
    const body = (categoryId: string, extra: object = {}) => ({
      amount: 186400,
      description: 'Compra de prueba',
      date: '2026-10-16',
      categoryId,
      ...extra,
    });

    it(`el filtro por mes incluye el día 1 y el último día de cada ${label} (fechas en UTC)`, async () => {
      const { token } = await newUser();
      const cat = (await cats(token)).find((c) => c.name === defaultCat)!;
      for (const date of ['2026-11-01', '2026-11-30', '2026-12-01']) {
        await api()
          .post(`/api/${path}`)
          .set(auth(token))
          .send(body(cat._id, { date }))
          .expect(201);
      }
      const dates = async (m: number) =>
        (
          (
            await api()
              .get(`/api/${path}?year=2026&month=${m}`)
              .set(auth(token))
              .expect(200)
          ).body as Movement[]
        )
          .map((x) => x.date.slice(0, 10))
          .sort();
      expect(await dates(11)).toEqual(['2026-11-01', '2026-11-30']);
      expect(await dates(12)).toEqual(['2026-12-01']);
    });

    it(`crea, lista por mes, edita y elimina un ${label}`, async () => {
      const { token } = await newUser();
      const all = await cats(token);
      const cat = all.find((c) => c.name === defaultCat)!;

      const created = (
        await api()
          .post(`/api/${path}`)
          .set(auth(token))
          .send(body(cat._id, { notes: '  detalle  ' }))
          .expect(201)
      ).body as Movement;
      expect(created.notes).toBe('detalle');

      const month = (
        await api()
          .get(`/api/${path}?year=2026&month=10`)
          .set(auth(token))
          .expect(200)
      ).body as Movement[];
      expect(month.map((m) => m._id)).toEqual([created._id]);
      expect(
        (await api().get(`/api/${path}?year=2026&month=9`).set(auth(token)))
          .body,
      ).toEqual([]);

      const edited = (
        await api()
          .put(`/api/${path}/${created._id}`)
          .set(auth(token))
          .send(body(cat._id, { amount: 200000, description: 'Editado' }))
          .expect(200)
      ).body as Movement;
      expect(edited.amount).toBe(200000);
      expect(edited.description).toBe('Editado');

      await api()
        .delete(`/api/${path}/${created._id}`)
        .set(auth(token))
        .expect(200);
      await api()
        .delete(`/api/${path}/${created._id}`)
        .set(auth(token))
        .expect(404);
    });

    it('valida monto, descripción, fecha, notas y null', async () => {
      const { token } = await newUser();
      const cat = (await cats(token)).find((c) => c.name === defaultCat)!;
      const post = (b: object) =>
        api().post(`/api/${path}`).set(auth(token)).send(b);
      await post(body(cat._id, { amount: 0 })).expect(400);
      await post(body(cat._id, { amount: -5 })).expect(400);
      await post(body(cat._id, { amount: 1e13 })).expect(400);
      await post(body(cat._id, { amount: 10.555 })).expect(400);
      await post(body(cat._id, { amount: '100' })).expect(400);
      await post(body(cat._id, { description: '   ' })).expect(400);
      await post(body(cat._id, { description: 'x'.repeat(121) })).expect(400);
      await post(body(cat._id, { date: 'ayer' })).expect(400);
      // Días que no existen o años absurdos: antes pasaban o terminaban en 500.
      for (const date of ['2026-02-31', '0001-01-01', '9999-12-31']) {
        await post(body(cat._id, { date })).expect(400);
      }
      // recurringId ya no se acepta del cliente (lo asigna el servicio de recurrentes).
      await post(body(cat._id, { notes: 'n'.repeat(501) })).expect(400);
      await post(body(cat._id, { notes: null })).expect(400);
      await post(body('no-es-un-id')).expect(400);
    });

    it('rechaza categorías inactivas, de otro tipo o de otro usuario al crear', async () => {
      const a = await newUser();
      const b = await newUser();
      const all = await cats(a.token);
      const good = all.find((c) => c.name === defaultCat)!;
      const wrongKind = all.find((c) => c.type === other)!;
      const post = (token: string, categoryId: string) =>
        api().post(`/api/${path}`).set(auth(token)).send(body(categoryId));

      await post(a.token, wrongKind._id).expect(400);
      // De otro usuario: se comporta como si no existiera.
      const foreign = (await post(b.token, good._id).expect(400)).body as {
        message: string;
      };
      expect(foreign.message).toContain('no existe');

      await api()
        .patch(`/api/categories/${good._id}/status`)
        .set(auth(a.token))
        .send({ isActive: false })
        .expect(200);
      const inactive = (await post(a.token, good._id).expect(400)).body as {
        message: string;
      };
      expect(inactive.message).toContain('inactiva');
    });

    it('un movimiento conserva su categoría inactiva al editarlo, pero no puede cambiar a otra inactiva', async () => {
      const { token } = await newUser();
      const all = await cats(token);
      const keep = all.find((c) => c.name === defaultCat)!;
      const created = (
        await api()
          .post(`/api/${path}`)
          .set(auth(token))
          .send(body(keep._id))
          .expect(201)
      ).body as Movement;

      await api()
        .patch(`/api/categories/${keep._id}/status`)
        .set(auth(token))
        .send({ isActive: false })
        .expect(200);

      // Misma categoría (ya inactiva): se puede editar el resto.
      await api()
        .put(`/api/${path}/${created._id}`)
        .set(auth(token))
        .send(body(keep._id, { description: 'Sigue en la inactiva' }))
        .expect(200);

      // Cambiar a otra categoría inactiva no.
      const other2 = all.find(
        (c) =>
          c._id !== keep._id &&
          (c.type === 'both' ||
            c.type === (path === 'expenses' ? 'expense' : 'income')),
      )!;
      await api()
        .patch(`/api/categories/${other2._id}/status`)
        .set(auth(token))
        .send({ isActive: false })
        .expect(200);
      await api()
        .put(`/api/${path}/${created._id}`)
        .set(auth(token))
        .send(body(other2._id))
        .expect(400);
    });

    it('aísla por usuario y trata ids o fechas inválidas sin 500', async () => {
      const a = await newUser();
      const b = await newUser();
      const cat = (await cats(a.token)).find((c) => c.name === defaultCat)!;
      const created = (
        await api()
          .post(`/api/${path}`)
          .set(auth(a.token))
          .send(body(cat._id))
          .expect(201)
      ).body as Movement;
      const catB = (await cats(b.token)).find((c) => c.name === defaultCat)!;

      await api()
        .put(`/api/${path}/${created._id}`)
        .set(auth(b.token))
        .send(body(catB._id))
        .expect(404);
      await api()
        .delete(`/api/${path}/${created._id}`)
        .set(auth(b.token))
        .expect(404);
      expect(
        (await api().get(`/api/${path}`).set(auth(b.token)).expect(200)).body,
      ).toEqual([]);

      await api()
        .delete(`/api/${path}/no-es-un-id`)
        .set(auth(a.token))
        .expect(404);
      await api()
        .get(`/api/${path}?year=abc&month=10`)
        .set(auth(a.token))
        .expect(400);
      await api()
        .get(`/api/${path}?year=2026&month=13`)
        .set(auth(a.token))
        .expect(400);
      await api().get(`/api/${path}`).expect(401);
    });
  });

  it('GET /api/expenses/:id con id inválido responde 404, y /summary valida el mes', async () => {
    const { token } = await newUser();
    await api().get('/api/expenses/no-es-un-id').set(auth(token)).expect(404);
    await api()
      .get('/api/expenses/summary?year=2026&month=0')
      .set(auth(token))
      .expect(400);
    await api()
      .get('/api/expenses/summary?year=2026&month=10')
      .set(auth(token))
      .expect(200);
  });
});
