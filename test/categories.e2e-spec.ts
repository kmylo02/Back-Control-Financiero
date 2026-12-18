import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { configureApp } from './../src/app.setup';
import { categoriesIsActive } from './../src/migrations/scripts/20261217-0900-categories-is-active';

interface Cat {
  _id: string;
  name: string;
  type: string;
  isDefault: boolean;
  isActive: boolean;
  inactivatedAt: string | null;
  usageCount: number;
}

describe('Categorías /api/categories (e2e)', () => {
  let app: INestApplication<App>;
  let db: Connection;
  const runId = new Types.ObjectId().toString();
  const emails: string[] = [];
  let userCounter = 0;

  const api = () => request(app.getHttpServer());

  /** Usuario nuevo con su propia IP (el limitador por IP no se mezcla entre pruebas). */
  async function newUser(): Promise<{ token: string; userId: string }> {
    const email = `cat-${runId}-${userCounter++}@e2e.test`;
    emails.push(email);
    const res = await request
      .agent(app.getHttpServer())
      .set('X-Forwarded-For', `10.30.0.${userCounter}`)
      .post('/api/auth/register')
      .send({ name: 'Cat E2E', email, password: 'clave-segura-1' })
      .expect(201);
    const body = res.body as { access_token: string; user: { id: string } };
    return { token: body.access_token, userId: body.user.id };
  }

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const list = async (token: string, query = ''): Promise<Cat[]> =>
    (await api().get(`/api/categories${query}`).set(auth(token)).expect(200))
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

  it('las categorías base vienen activas y con usageCount 0', async () => {
    const { token } = await newUser();
    const cats = await list(token);
    expect(cats.length).toBeGreaterThanOrEqual(13);
    expect(cats.every((c) => c.isActive && c.usageCount === 0)).toBe(true);
  });

  it('crea una categoría y rechaza el mismo nombre sin importar mayúsculas', async () => {
    const { token } = await newUser();
    await api()
      .post('/api/categories')
      .set(auth(token))
      .send({ name: 'Mascotas', type: 'expense', color: '#ef4444' })
      .expect(201);
    const dup = await api()
      .post('/api/categories')
      .set(auth(token))
      .send({ name: '  mascotas ' })
      .expect(409);
    expect(JSON.stringify(dup.body)).toContain('Ya tienes una categoría');
    // También choca con una base.
    await api()
      .post('/api/categories')
      .set(auth(token))
      .send({ name: 'SALUD' })
      .expect(409);
  });

  it('el nombre sigue ocupado aunque la categoría esté inactiva', async () => {
    const { token } = await newUser();
    const created = (
      await api()
        .post('/api/categories')
        .set(auth(token))
        .send({ name: 'Viajes' })
        .expect(201)
    ).body as Cat;
    await api()
      .patch(`/api/categories/${created._id}/status`)
      .set(auth(token))
      .send({ isActive: false })
      .expect(200);
    await api()
      .post('/api/categories')
      .set(auth(token))
      .send({ name: 'viajes' })
      .expect(409);
  });

  it('valida nombre, color y tipo', async () => {
    const { token } = await newUser();
    const post = (body: object) =>
      api().post('/api/categories').set(auth(token)).send(body);
    await post({ name: 'x' }).expect(400);
    await post({ name: 'a'.repeat(41) }).expect(400);
    await post({ name: 'Valida', color: 'rojo' }).expect(400);
    await post({ name: 'Valida', type: 'otro' }).expect(400);
    await post({ name: 'Valida', color: null }).expect(400);
    await post({ name: 'Valida', icon: '<script>' }).expect(400);
    // En la edición, null tampoco vale (antes daba 500).
    const cats = await list(token);
    await api()
      .put(`/api/categories/${cats[0]._id}`)
      .set(auth(token))
      .send({ type: null })
      .expect(400);
  });

  it('inactivar y reactivar; active=true solo trae activas, active=false solo inactivas', async () => {
    const { token } = await newUser();
    const cats = await list(token);
    const salud = cats.find((c) => c.name === 'Salud')!;

    const off = (
      await api()
        .patch(`/api/categories/${salud._id}/status`)
        .set(auth(token))
        .send({ isActive: false })
        .expect(200)
    ).body as Cat;
    expect(off.isActive).toBe(false);
    expect(off.inactivatedAt).not.toBeNull();

    const active = await list(token, '?active=true');
    expect(active.some((c) => c.name === 'Salud')).toBe(false);
    const inactive = await list(token, '?active=false');
    expect(inactive.map((c) => c.name)).toEqual(['Salud']);
    expect((await list(token)).some((c) => c.name === 'Salud')).toBe(true);

    const on = (
      await api()
        .patch(`/api/categories/${salud._id}/status`)
        .set(auth(token))
        .send({ isActive: true })
        .expect(200)
    ).body as Cat;
    expect(on.isActive).toBe(true);
    expect(on.inactivatedAt).toBeNull();
  });

  it('las categorías base no se renombran ni cambian de tipo, pero sí se editan en lo demás', async () => {
    const { token } = await newUser();
    const salud = (await list(token)).find((c) => c.name === 'Salud')!;
    const put = (body: object) =>
      api().put(`/api/categories/${salud._id}`).set(auth(token)).send(body);
    await put({ name: 'Médico' }).expect(400);
    await put({ type: 'income' }).expect(400);
    // Mandar el mismo nombre y tipo (lo hace el formulario completo) es válido.
    await put({ name: 'Salud', type: 'expense', color: '#06b6d4' }).expect(200);
  });

  it('con movimientos: cuenta el uso y no deja cambiar el tipo; sin ellos sí', async () => {
    const { token, userId } = await newUser();
    const mine = (
      await api()
        .post('/api/categories')
        .set(auth(token))
        .send({ name: 'Extras', type: 'expense' })
        .expect(201)
    ).body as Cat;
    const free = (
      await api()
        .post('/api/categories')
        .set(auth(token))
        .send({ name: 'Libre', type: 'expense' })
        .expect(201)
    ).body as Cat;

    await db.collection('expenses').insertMany([
      {
        userId: new Types.ObjectId(userId),
        categoryId: new Types.ObjectId(mine._id),
        amount: 1000,
        date: new Date(),
      },
      {
        userId: new Types.ObjectId(userId),
        categoryId: new Types.ObjectId(mine._id),
        amount: 2000,
        date: new Date(),
      },
    ]);

    const cats = await list(token);
    expect(cats.find((c) => c._id === mine._id)!.usageCount).toBe(2);
    expect(cats.find((c) => c._id === free._id)!.usageCount).toBe(0);

    await api()
      .put(`/api/categories/${mine._id}`)
      .set(auth(token))
      .send({ type: 'income' })
      .expect(409);
    await api()
      .put(`/api/categories/${free._id}`)
      .set(auth(token))
      .send({ type: 'income' })
      .expect(200);
    // Renombrar sí se puede aunque tenga movimientos, si no choca con otra.
    await api()
      .put(`/api/categories/${mine._id}`)
      .set(auth(token))
      .send({ name: 'Extras 2' })
      .expect(200);
    await api()
      .put(`/api/categories/${mine._id}`)
      .set(auth(token))
      .send({ name: 'LIBRE' })
      .expect(409);
  });

  it('inactivar no toca los movimientos que ya usan la categoría', async () => {
    const { token, userId } = await newUser();
    const cat = (
      await api()
        .post('/api/categories')
        .set(auth(token))
        .send({ name: 'Temporal' })
        .expect(201)
    ).body as Cat;
    await db.collection('expenses').insertOne({
      userId: new Types.ObjectId(userId),
      categoryId: new Types.ObjectId(cat._id),
      amount: 500,
      date: new Date(),
    });
    await api()
      .patch(`/api/categories/${cat._id}/status`)
      .set(auth(token))
      .send({ isActive: false })
      .expect(200);
    const row = (await list(token, '?active=false'))[0];
    expect(row.usageCount).toBe(1);
    expect(
      await db
        .collection('expenses')
        .countDocuments({ categoryId: new Types.ObjectId(cat._id) }),
    ).toBe(1);
  });

  it('DELETE ya no borra: responde 405 y la categoría sigue ahí', async () => {
    const { token } = await newUser();
    const cat = (
      await api()
        .post('/api/categories')
        .set(auth(token))
        .send({ name: 'Intocable' })
        .expect(201)
    ).body as Cat;
    await api()
      .delete(`/api/categories/${cat._id}`)
      .set(auth(token))
      .expect(405);
    expect((await list(token)).some((c) => c._id === cat._id)).toBe(true);
  });

  it('no se puede tocar la categoría de otro usuario ni un id inválido', async () => {
    const a = await newUser();
    const b = await newUser();
    const catA = (await list(a.token))[0];
    await api()
      .patch(`/api/categories/${catA._id}/status`)
      .set(auth(b.token))
      .send({ isActive: false })
      .expect(404);
    await api()
      .put(`/api/categories/${catA._id}`)
      .set(auth(b.token))
      .send({ color: '#000000' })
      .expect(404);
    await api()
      .patch('/api/categories/no-es-un-id/status')
      .set(auth(a.token))
      .send({ isActive: false })
      .expect(404);
    await api()
      .patch(`/api/categories/${catA._id}/status`)
      .set(auth(a.token))
      .send({ isActive: 'no' })
      .expect(400);
  });

  it('exige sesión', async () => {
    await api().get('/api/categories').expect(401);
  });

  describe('migración 20261217-0900-categories-is-active', () => {
    it('up agrega isActive solo donde falta y es idempotente; down no toca las inactivas', async () => {
      // Base temporal propia: la migración recorre toda la colección y no debe tocar la compartida.
      const scratch = db.getClient().db(`mig-cat-${runId}`);
      const raw = scratch.collection('categories');
      const uid = new Types.ObjectId();
      try {
        const inserted = (
          await raw.insertMany([
            { userId: uid, name: 'vieja', type: 'expense', isDefault: false },
            {
              userId: uid,
              name: 'apagada',
              type: 'expense',
              isDefault: false,
              isActive: false,
              inactivatedAt: new Date(),
            },
          ])
        ).insertedIds;
        const legacy = inserted[0];
        const inactive = inserted[1];

        await categoriesIsActive.up(scratch);
        await categoriesIsActive.up(scratch);
        expect(await raw.findOne({ _id: legacy })).toMatchObject({
          isActive: true,
          inactivatedAt: null,
        });
        expect((await raw.findOne({ _id: inactive }))?.isActive).toBe(false);

        await categoriesIsActive.down(scratch);
        expect(await raw.findOne({ _id: legacy })).not.toHaveProperty(
          'isActive',
        );
        expect((await raw.findOne({ _id: inactive }))?.isActive).toBe(false);
      } finally {
        await scratch.dropDatabase();
      }
    });
  });

  it('inactivar dos veces no cambia la fecha de inactivación', async () => {
    const { token } = await newUser();
    const created = (
      await api()
        .post('/api/categories')
        .set(auth(token))
        .send({ name: 'Doble' })
        .expect(201)
    ).body as Cat;
    const url = `/api/categories/${created._id}/status`;
    const first = (
      await api()
        .patch(url)
        .set(auth(token))
        .send({ isActive: false })
        .expect(200)
    ).body as Cat;
    const second = (
      await api()
        .patch(url)
        .set(auth(token))
        .send({ isActive: false })
        .expect(200)
    ).body as Cat;
    expect(second.inactivatedAt).toBe(first.inactivatedAt);
  });

  it('una categoría anterior a la migración (sin isActive) cuenta como activa', async () => {
    const { token, userId } = await newUser();
    await list(token); // siembra
    await db.collection('categories').insertOne({
      userId: new Types.ObjectId(userId),
      name: 'Sin campo',
      type: 'expense',
      isDefault: false,
    });
    const active = await list(token, '?active=true');
    expect(active.some((c) => c.name === 'Sin campo' && c.isActive)).toBe(true);
    expect((await list(token, '?active=false')).length).toBe(0);
  });

  it('ignora las tildes al comparar nombres', async () => {
    const { token } = await newUser();
    await api()
      .post('/api/categories')
      .set(auth(token))
      .send({ name: 'Educacion' })
      .expect(409);
  });
});
