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
interface YearMonth {
  month: number;
  expenses: number;
  movementExpenses: number;
  agendaPaid: number;
  incomes: number;
  balance: number;
  savingsRate: number | null;
}
interface Yearly {
  months: YearMonth[];
  totalExpenses: number;
  totalIncomes: number;
  savingsRate: number | null;
  activeMonths: number;
  averageMonthlyExpense: number;
}
interface Breakdown {
  categoryId: { _id: string; name: string } | string;
  limit: number;
  spent: number;
  pending: number;
  usagePercent: number;
  projectedPercent: number;
}
interface Monthly {
  totalExpenses: number;
  agendaTotalPaid: number;
  agendaTotalPending: number;
  totalGastado: number;
  balance: number;
  byCategory: { _id: string; total: number }[];
  budget: {
    totalSpent: number;
    totalPending: number;
    projected: number;
    remaining: number | null;
    usagePercent: number | null;
    projectedPercent: number | null;
    categoryBreakdown: Breakdown[];
  };
}

describe('Presupuesto y Reportes (e2e)', () => {
  let app: INestApplication<App>;
  let db: Connection;
  const runId = new Types.ObjectId().toString();
  const emails: string[] = [];
  let counter = 0;

  const api = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function newUser(): Promise<string> {
    const email = `bud-${runId}-${counter++}@e2e.test`;
    emails.push(email);
    const res = await request
      .agent(app.getHttpServer())
      .set('X-Forwarded-For', `10.70.0.${counter}`)
      .post('/api/auth/register')
      .send({ name: 'Presupuesto E2E', email, password: 'clave-segura-1' })
      .expect(201);
    return (res.body as { access_token: string }).access_token;
  }

  async function categories(token: string) {
    const all = (
      await api().get('/api/categories').set(auth(token)).expect(200)
    ).body as Cat[];
    const exp = all.filter((c) => c.type === 'expense');
    return {
      food: exp.find((c) => c.name === 'Alimentación')!,
      other: exp.find((c) => c.name !== 'Alimentación')!,
      income: all.find((c) => c.type === 'income')!,
    };
  }

  /** Siembra octubre de 2026: ingreso 1.000, gasto 100 + pago pagado 300, pendiente 200. */
  async function seed(token: string) {
    const { food, other, income } = await categories(token);
    await api()
      .post('/api/incomes')
      .set(auth(token))
      .send({
        amount: 1000,
        description: 'Salario',
        categoryId: income._id,
        date: '2026-10-05',
      })
      .expect(201);
    await api()
      .post('/api/expenses')
      .set(auth(token))
      .send({
        amount: 100,
        description: 'Mercado',
        categoryId: food._id,
        date: '2026-10-06',
      })
      .expect(201);
    const bill = (extra: object) =>
      api()
        .post('/api/bill-items')
        .set(auth(token))
        .send({ year: 2026, month: 10, dueDay: 10, ...extra })
        .expect(201);
    await bill({
      name: 'Arriendo',
      amount: 300,
      categoryId: other._id,
      paid: true,
    });
    await bill({ name: 'Cuota', amount: 200, categoryId: food._id });
    await bill({ name: 'Sin categoría', amount: 50, paid: true });
    return { food, other, income };
  }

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
    for (const c of [
      'categories',
      'billitems',
      'incomes',
      'expenses',
      'budgets',
    ]) {
      await db.collection(c).deleteMany({ userId: { $in: ids } });
    }
    await db.collection('users').deleteMany({ _id: { $in: ids } });
    await app.close();
  });

  it('el resumen anual suma los pagos de agenda pagados (no los pendientes)', async () => {
    const token = await newUser();
    await seed(token);
    const y = (
      await api().get('/api/reports/yearly/2026').set(auth(token)).expect(200)
    ).body as Yearly;
    const oct = y.months[9];
    expect(oct.movementExpenses).toBe(100);
    expect(oct.agendaPaid).toBe(350); // 300 + 50 sin categoría; el pendiente no cuenta
    expect(oct.expenses).toBe(450);
    expect(oct.incomes).toBe(1000);
    expect(oct.balance).toBe(550);
    expect(oct.savingsRate).toBe(55);
    expect(y.months[0].savingsRate).toBeNull();
    expect(y.totalExpenses).toBe(450);
    expect(y.savingsRate).toBe(55);
    expect(y.activeMonths).toBe(1);
    expect(y.averageMonthlyExpense).toBe(450);
  });

  it('el resumen mensual junta agenda y movimientos por categoría y proyecta lo pendiente', async () => {
    const token = await newUser();
    const { food, other } = await seed(token);
    await api()
      .post('/api/budgets')
      .set(auth(token))
      .send({
        year: 2026,
        month: 10,
        totalLimit: 1000,
        categoryLimits: [
          { categoryId: food._id, limit: 250 },
          { categoryId: other._id, limit: 200 },
        ],
      })
      .expect(201);

    const m = (
      await api()
        .get('/api/reports/monthly/2026/10')
        .set(auth(token))
        .expect(200)
    ).body as Monthly;
    expect(m.totalGastado).toBe(450);
    expect(m.agendaTotalPending).toBe(200);
    expect(m.balance).toBe(550);
    expect(m.budget.totalSpent).toBe(450);
    expect(m.budget.totalPending).toBe(200);
    expect(m.budget.projected).toBe(650);
    expect(m.budget.remaining).toBe(550);
    expect(m.budget.usagePercent).toBe(45);
    expect(m.budget.projectedPercent).toBe(65);

    const byName = (n: string) =>
      m.budget.categoryBreakdown.find(
        (c) => typeof c.categoryId === 'object' && c.categoryId.name === n,
      )!;
    // Alimentación: gastó 100, le faltan 200 por pagar de 250 → se pasará.
    expect(byName('Alimentación')).toMatchObject({
      spent: 100,
      pending: 200,
      usagePercent: 40,
      projectedPercent: 120,
    });
    // La otra categoría: 300 pagados de la agenda frente a 200 → excedida.
    const otherRow = m.budget.categoryBreakdown.find(
      (c) => typeof c.categoryId === 'object' && c.categoryId._id === other._id,
    )!;
    expect(otherRow).toMatchObject({ spent: 300, usagePercent: 150 });
  });

  it('guardar solo el límite total conserva los límites por categoría', async () => {
    const token = await newUser();
    const { food } = await categories(token);
    const body = { year: 2026, month: 10, totalLimit: 500 };
    await api()
      .post('/api/budgets')
      .set(auth(token))
      .send({ ...body, categoryLimits: [{ categoryId: food._id, limit: 100 }] })
      .expect(201);
    await api()
      .post('/api/budgets')
      .set(auth(token))
      .send({ ...body, totalLimit: 800 })
      .expect(201);
    const b = (
      await api().get('/api/budgets/2026/10').set(auth(token)).expect(200)
    ).body as { totalLimit: number; categoryLimits: unknown[] };
    expect(b.totalLimit).toBe(800);
    expect(b.categoryLimits).toHaveLength(1);

    // Enviar una lista vacía sí los quita.
    await api()
      .post('/api/budgets')
      .set(auth(token))
      .send({ ...body, categoryLimits: [] })
      .expect(201);
    const c = (
      await api().get('/api/budgets/2026/10').set(auth(token)).expect(200)
    ).body as { categoryLimits: unknown[] };
    expect(c.categoryLimits).toHaveLength(0);
  });

  it('valida el presupuesto: montos, periodo, categorías y duplicados', async () => {
    const token = await newUser();
    const other = await newUser();
    const { food, income } = await categories(token);
    const foreign = (await categories(other)).food;
    const post = (extra: object) =>
      api()
        .post('/api/budgets')
        .set(auth(token))
        .send({ year: 2026, month: 10, totalLimit: 500, ...extra });

    await post({ totalLimit: 0 }).expect(400);
    await post({ totalLimit: -5 }).expect(400);
    await post({ totalLimit: 'mucho' }).expect(400);
    await post({ month: 13 }).expect(400);
    await post({ year: 1999 }).expect(400);
    await post({ categoryLimits: [{ categoryId: food._id, limit: 0 }] }).expect(
      400,
    );
    await post({
      categoryLimits: [{ categoryId: income._id, limit: 10 }],
    }).expect(400);
    await post({
      categoryLimits: [{ categoryId: foreign._id, limit: 10 }],
    }).expect(400);
    await post({
      categoryLimits: [
        { categoryId: food._id, limit: 10 },
        { categoryId: food._id, limit: 20 },
      ],
    }).expect(400);
  });

  it('rechaza periodos inválidos en la URL y no mezcla usuarios', async () => {
    const token = await newUser();
    const other = await newUser();
    await api().get('/api/reports/yearly/abc').set(auth(token)).expect(400);
    await api()
      .get('/api/reports/monthly/2026/13')
      .set(auth(token))
      .expect(400);
    await api().get('/api/reports/compare/2026/0').set(auth(token)).expect(400);
    await api().get('/api/budgets/2026/99').set(auth(token)).expect(400);
    await api().delete('/api/budgets/2026/abc').set(auth(token)).expect(400);

    await api()
      .post('/api/budgets')
      .set(auth(token))
      .send({ year: 2026, month: 10, totalLimit: 500 })
      .expect(201);
    const m = (
      await api()
        .get('/api/reports/monthly/2026/10')
        .set(auth(other))
        .expect(200)
    ).body as Monthly;
    expect(m.budget.remaining).toBeNull();
    await api().delete('/api/budgets/2026/10').set(auth(other)).expect(404);
  });
});
