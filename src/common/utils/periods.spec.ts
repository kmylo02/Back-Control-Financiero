// ESPEJO: mismo contenido (salvo formato) que backend/src/common/utils/periods.spec.ts. Solo toBe/toEqual (Jasmine y Jest).
import {
  PayConfig,
  PeriodBill,
  autoPeriodOf,
  currentPeriod,
  defaultPayConfig,
  effectiveDueDay,
  groupByPeriod,
  isValidOverride,
  normalizePayConfig,
  periodCount,
  periodOf,
  periodPayDay,
  periodStatus,
} from './periods';

const monthly: PayConfig = { frequency: 'monthly', payDays: [1] };
const biweekly: PayConfig = { frequency: 'biweekly', payDays: [15, 30] };

const bill = (over: Partial<PeriodBill> = {}): PeriodBill => ({
  amount: 100,
  dueDay: 10,
  year: 2026,
  month: 10,
  status: 'pending',
  ...over,
});

describe('normalizePayConfig', () => {
  it('cae a mensual [1] con datos ausentes o corruptos', () => {
    const base = defaultPayConfig();
    expect(normalizePayConfig(undefined)).toEqual(base);
    expect(normalizePayConfig(null)).toEqual(base);
    expect(normalizePayConfig('x')).toEqual(base);
    expect(normalizePayConfig({})).toEqual(base);
    expect(normalizePayConfig({ frequency: 'monthly', payDays: [] })).toEqual(
      base,
    );
    expect(
      normalizePayConfig({ frequency: 'monthly', payDays: [1, 2] }),
    ).toEqual(base);
    expect(normalizePayConfig({ frequency: 'monthly', payDays: [0] })).toEqual(
      base,
    );
    expect(normalizePayConfig({ frequency: 'monthly', payDays: [32] })).toEqual(
      base,
    );
    expect(
      normalizePayConfig({ frequency: 'monthly', payDays: [1.5] }),
    ).toEqual(base);
    expect(normalizePayConfig({ frequency: 'weekly', payDays: [1] })).toEqual(
      base,
    );
  });

  it('acepta mensual y quincenal válidos', () => {
    expect(normalizePayConfig({ frequency: 'monthly', payDays: [5] })).toEqual({
      frequency: 'monthly',
      payDays: [5],
    });
    expect(
      normalizePayConfig({ frequency: 'biweekly', payDays: [15, 30] }),
    ).toEqual(biweekly);
    expect(
      normalizePayConfig({ frequency: 'biweekly', payDays: [30, 31] }),
    ).toEqual({
      frequency: 'biweekly',
      payDays: [30, 31],
    });
  });

  it('rechaza quincenal desordenado, repetido, incompleto o con nulos', () => {
    const base = defaultPayConfig();
    expect(
      normalizePayConfig({ frequency: 'biweekly', payDays: [30, 15] }),
    ).toEqual(base);
    expect(
      normalizePayConfig({ frequency: 'biweekly', payDays: [15, 15] }),
    ).toEqual(base);
    expect(
      normalizePayConfig({ frequency: 'biweekly', payDays: [15] }),
    ).toEqual(base);
    expect(
      normalizePayConfig({ frequency: 'biweekly', payDays: [15, null] }),
    ).toEqual(base);
    expect(
      normalizePayConfig({ frequency: 'biweekly', payDays: [15, 30, 31] }),
    ).toEqual(base);
  });
});

describe('effectiveDueDay', () => {
  it('el 31 cae el último día de los meses cortos', () => {
    expect(effectiveDueDay(31, 2026, 2)).toBe(28);
    expect(effectiveDueDay(31, 2028, 2)).toBe(29);
    expect(effectiveDueDay(31, 2026, 4)).toBe(30);
    expect(effectiveDueDay(31, 2026, 6)).toBe(30);
    expect(effectiveDueDay(31, 2026, 9)).toBe(30);
    expect(effectiveDueDay(31, 2026, 11)).toBe(30);
    expect(effectiveDueDay(31, 2026, 10)).toBe(31);
    expect(effectiveDueDay(15, 2026, 2)).toBe(15);
  });
});

describe('autoPeriodOf', () => {
  it('mensual: siempre el periodo 1', () => {
    expect(periodCount(monthly)).toBe(1);
    expect(autoPeriodOf(1, 2026, 10, monthly)).toBe(1);
    expect(autoPeriodOf(31, 2026, 10, monthly)).toBe(1);
  });

  it('quincenal [15, 30]: hasta el 15 inclusive va al sueldo 1', () => {
    expect(autoPeriodOf(1, 2026, 10, biweekly)).toBe(1);
    expect(autoPeriodOf(15, 2026, 10, biweekly)).toBe(1);
    expect(autoPeriodOf(16, 2026, 10, biweekly)).toBe(2);
    expect(autoPeriodOf(31, 2026, 10, biweekly)).toBe(2);
  });

  it('quincenal [1, 16] y [10, 25] (fechas no estándar)', () => {
    const a: PayConfig = { frequency: 'biweekly', payDays: [1, 16] };
    expect(autoPeriodOf(1, 2026, 10, a)).toBe(1);
    expect(autoPeriodOf(2, 2026, 10, a)).toBe(2);
    const b: PayConfig = { frequency: 'biweekly', payDays: [10, 25] };
    expect(autoPeriodOf(10, 2026, 10, b)).toBe(1);
    expect(autoPeriodOf(11, 2026, 10, b)).toBe(2);
  });

  it('febrero: [15, 31] cobra el 28 o el 29 y un pago del 31 cae el último día', () => {
    const cfg: PayConfig = { frequency: 'biweekly', payDays: [15, 31] };
    expect(periodPayDay(2, 2026, 2, cfg)).toBe(28);
    expect(periodPayDay(2, 2028, 2, cfg)).toBe(29);
    expect(autoPeriodOf(31, 2026, 2, cfg)).toBe(2);
    expect(autoPeriodOf(15, 2026, 2, cfg)).toBe(1);
  });

  it('[30, 31] en febrero: sigue habiendo dos periodos y no falla', () => {
    const cfg: PayConfig = { frequency: 'biweekly', payDays: [30, 31] };
    expect(periodCount(cfg)).toBe(2);
    expect(periodPayDay(1, 2026, 2, cfg)).toBe(28);
    expect(periodPayDay(2, 2026, 2, cfg)).toBe(28);
    // Todo el mes cae en el corte del primer sueldo.
    expect(autoPeriodOf(28, 2026, 2, cfg)).toBe(1);
    const groups = groupByPeriod(
      [bill({ month: 2, dueDay: 28 })],
      [],
      2026,
      2,
      cfg,
    );
    expect(groups.length).toBe(2);
    expect(groups[0].bills.length).toBe(1);
    expect(groups[1].bills.length).toBe(0);
  });
});

describe('periodOf (periodo manual)', () => {
  it('el override vale si aplica a la configuración', () => {
    expect(periodOf(bill({ dueDay: 28, periodOverride: 1 }), biweekly)).toBe(1);
    expect(periodOf(bill({ dueDay: 3, periodOverride: 2 }), biweekly)).toBe(2);
  });

  it('con configuración mensual el override al periodo 2 se ignora', () => {
    expect(isValidOverride(2, monthly)).toBe(false);
    expect(periodOf(bill({ periodOverride: 2 }), monthly)).toBe(1);
  });

  it('override nulo, ausente o inválido usa el automático', () => {
    expect(periodOf(bill({ dueDay: 20, periodOverride: null }), biweekly)).toBe(
      2,
    );
    expect(periodOf(bill({ dueDay: 20 }), biweekly)).toBe(2);
    expect(
      periodOf(bill({ dueDay: 20, periodOverride: 3 as never }), biweekly),
    ).toBe(2);
  });

  it('cambiar la configuración recalcula en lectura, sin tocar el pago', () => {
    const b = bill({ dueDay: 20 });
    expect(periodOf(b, biweekly)).toBe(2);
    expect(periodOf(b, monthly)).toBe(1);
  });
});

describe('currentPeriod', () => {
  it('usa el mismo corte que el automático', () => {
    expect(currentPeriod({ year: 2026, month: 10, day: 15 }, biweekly)).toBe(1);
    expect(currentPeriod({ year: 2026, month: 10, day: 16 }, biweekly)).toBe(2);
    expect(currentPeriod({ year: 2026, month: 10, day: 20 }, monthly)).toBe(1);
  });
});

describe('periodStatus', () => {
  it('sin sueldo, sobra o falta (cero cuenta como sobra)', () => {
    expect(periodStatus(null)).toBe('none');
    expect(periodStatus(0)).toBe('surplus');
    expect(periodStatus(500)).toBe('surplus');
    expect(periodStatus(-1)).toBe('shortfall');
  });
});

describe('groupByPeriod', () => {
  const bills: PeriodBill[] = [
    bill({ amount: 1000, dueDay: 5, status: 'paid' }),
    bill({ amount: 300, dueDay: 12 }),
    bill({ amount: 700, dueDay: 20 }),
    bill({ amount: 200, dueDay: 31, periodOverride: 1 }),
  ];

  it('quincenal con sueldos: totales, pagado, pendiente y balance por periodo', () => {
    const [p1, p2] = groupByPeriod(
      bills,
      [
        { periodIndex: 1, amount: 2000 },
        { periodIndex: 2, amount: 500 },
      ],
      2026,
      10,
      biweekly,
    );
    expect(p1.index).toBe(1);
    expect(p1.payDay).toBe(15);
    expect(p1.bills.length).toBe(3);
    expect(p1.total).toBe(1500);
    expect(p1.paid).toBe(1000);
    expect(p1.pending).toBe(500);
    expect(p1.salary).toBe(2000);
    expect(p1.balance).toBe(500);
    expect(p1.status).toBe('surplus');
    expect(p2.bills.length).toBe(1);
    expect(p2.total).toBe(700);
    expect(p2.balance).toBe(-200);
    expect(p2.status).toBe('shortfall');
  });

  it('ordena por día de vencimiento efectivo', () => {
    const [p1] = groupByPeriod(bills, [], 2026, 10, biweekly);
    expect(p1.bills.map((b) => b.dueDay)).toEqual([5, 12, 31]);
  });

  it('sin sueldo registrado no calcula balance', () => {
    const [p1] = groupByPeriod(bills, [], 2026, 10, monthly);
    expect(p1.salary).toBe(null);
    expect(p1.balance).toBe(null);
    expect(p1.status).toBe('none');
    expect(p1.total).toBe(2200);
  });

  it('mensual devuelve un solo periodo y un mes sin pagos no falla', () => {
    expect(groupByPeriod(bills, [], 2026, 10, monthly).length).toBe(1);
    const empty = groupByPeriod([], [], 2026, 10, biweekly);
    expect(empty.length).toBe(2);
    expect(empty[0].total).toBe(0);
  });

  it('ignora el sueldo de un periodo que la configuración ya no tiene', () => {
    const [p1] = groupByPeriod(
      [],
      [{ periodIndex: 2, amount: 900 }],
      2026,
      10,
      monthly,
    );
    expect(p1.salary).toBe(null);
  });
});
