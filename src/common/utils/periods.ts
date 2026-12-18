/**
 * Periodos de pago (Fase 11): a qué sueldo corresponde cada pago de la agenda.
 * Sin Angular: se comparte con la app móvil.
 *
 * ESPEJO: mismo contenido que backend/src/common/utils/periods.ts (y su spec), salvo el formato.
 * Si cambias uno, cambia el otro: el backend valida con las mismas reglas que el frontend muestra.
 *
 * Regla (decidida con el usuario):
 *  - Mensual: un solo periodo, todo el mes.
 *  - Quincenal con cobros en [a, b]: el periodo 1 cubre los pagos que vencen hasta el día `a`
 *    (inclusive) y el periodo 2 el resto del mes. Un pago que vence el 15 se paga con el sueldo
 *    del 15. El periodo nunca cruza de mes. `b` solo marca la fecha de cobro del segundo sueldo.
 *  - Los días 29–31 caen el último día de los meses cortos.
 *  - Un pago puede fijar su periodo a mano (`periodOverride`); si no aplica a la configuración
 *    vigente, se ignora y vale el automático. Así cambiar la configuración no migra datos.
 */

export type PayFrequency = 'monthly' | 'biweekly';
export type PeriodIndex = 1 | 2;

export interface PayConfig {
  frequency: PayFrequency;
  /** 1 día (mensual) o 2 días ascendentes (quincenal), cada uno de 1 a 31. */
  payDays: number[];
}

export interface PeriodBill {
  amount: number;
  dueDay: number;
  year: number;
  month: number;
  status: 'pending' | 'paid';
  periodOverride?: PeriodIndex | null;
}

export interface PeriodSalary {
  periodIndex: number;
  amount: number;
}

export type PeriodStatus = 'none' | 'surplus' | 'shortfall';

export interface PeriodSummary<T extends PeriodBill = PeriodBill> {
  index: PeriodIndex;
  /** Día del mes en que llega este sueldo (ya ajustado a meses cortos). */
  payDay: number;
  bills: T[];
  total: number;
  paid: number;
  pending: number;
  /** null = el usuario aún no registró el sueldo de este periodo. */
  salary: number | null;
  /** sueldo − total de pagos (null sin sueldo). */
  balance: number | null;
  status: PeriodStatus;
}

export function defaultPayConfig(): PayConfig {
  return { frequency: 'monthly', payDays: [1] };
}

const isDay = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 31;

/** Sanea la configuración guardada: cualquier dato viejo o corrupto cae a mensual [1]. */
export function normalizePayConfig(raw: unknown): PayConfig {
  if (!raw || typeof raw !== 'object') return defaultPayConfig();
  const { frequency, payDays } = raw as {
    frequency?: unknown;
    payDays?: unknown;
  };
  if (!Array.isArray(payDays)) return defaultPayConfig();
  if (frequency === 'biweekly') {
    if (
      payDays.length === 2 &&
      isDay(payDays[0]) &&
      isDay(payDays[1]) &&
      payDays[0] < payDays[1]
    ) {
      return { frequency: 'biweekly', payDays: [payDays[0], payDays[1]] };
    }
    return defaultPayConfig();
  }
  if (frequency === 'monthly' && payDays.length === 1 && isDay(payDays[0])) {
    return { frequency: 'monthly', payDays: [payDays[0]] };
  }
  return defaultPayConfig();
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Día en que cae un vencimiento: el 31 cae el último día de los meses cortos. */
export function effectiveDueDay(
  dueDay: number,
  year: number,
  month: number,
): number {
  return Math.min(Math.max(dueDay, 1), daysInMonth(year, month));
}

export function periodCount(config: PayConfig): 1 | 2 {
  return config.frequency === 'biweekly' ? 2 : 1;
}

/** Día del mes en que llega el sueldo del periodo (ajustado a meses cortos). */
export function periodPayDay(
  index: PeriodIndex,
  year: number,
  month: number,
  config: PayConfig,
): number {
  const day = config.payDays[Math.min(index, periodCount(config)) - 1] ?? 1;
  return effectiveDueDay(day, year, month);
}

/** Periodo que le toca a un vencimiento según la configuración, sin considerar el manual. */
export function autoPeriodOf(
  dueDay: number,
  year: number,
  month: number,
  config: PayConfig,
): PeriodIndex {
  if (periodCount(config) === 1) return 1;
  return effectiveDueDay(dueDay, year, month) <=
    periodPayDay(1, year, month, config)
    ? 1
    : 2;
}

export function isValidOverride(
  value: unknown,
  config: PayConfig,
): value is PeriodIndex {
  return (value === 1 || value === 2) && value <= periodCount(config);
}

/** Periodo del pago: el manual si aplica a la configuración vigente, si no el automático. */
export function periodOf(
  bill: Pick<PeriodBill, 'dueDay' | 'year' | 'month' | 'periodOverride'>,
  config: PayConfig,
): PeriodIndex {
  if (isValidOverride(bill.periodOverride, config)) return bill.periodOverride;
  return autoPeriodOf(bill.dueDay, bill.year, bill.month, config);
}

/** Periodo en curso hoy (el mismo corte que usa el automático para los pagos). */
export function currentPeriod(
  today: { year: number; month: number; day: number },
  config: PayConfig,
): PeriodIndex {
  return autoPeriodOf(today.day, today.year, today.month, config);
}

export function periodStatus(balance: number | null): PeriodStatus {
  if (balance === null) return 'none';
  return balance >= 0 ? 'surplus' : 'shortfall';
}

/**
 * Agrupa los pagos de UN mes por periodo, con totales y sobra/falta frente al sueldo.
 * Siempre devuelve un resumen por periodo de la configuración (aunque no tenga pagos).
 */
export function groupByPeriod<T extends PeriodBill>(
  bills: readonly T[],
  salaries: readonly PeriodSalary[],
  year: number,
  month: number,
  config: PayConfig,
): PeriodSummary<T>[] {
  const count = periodCount(config);
  const indexes: PeriodIndex[] = count === 2 ? [1, 2] : [1];
  return indexes.map((index) => {
    const rows = bills
      .filter((b) => periodOf(b, config) === index)
      .sort(
        (a, b) =>
          effectiveDueDay(a.dueDay, year, month) -
          effectiveDueDay(b.dueDay, year, month),
      );
    const paid = rows
      .filter((b) => b.status === 'paid')
      .reduce((s, b) => s + b.amount, 0);
    const pending = rows
      .filter((b) => b.status !== 'paid')
      .reduce((s, b) => s + b.amount, 0);
    const total = paid + pending;
    const salary =
      salaries.find((s) => s.periodIndex === index)?.amount ?? null;
    const balance = salary === null ? null : salary - total;
    return {
      index,
      payDay: periodPayDay(index, year, month, config),
      bills: rows,
      total,
      paid,
      pending,
      salary,
      balance,
      status: periodStatus(balance),
    };
  });
}
