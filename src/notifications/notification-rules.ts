import { CalendarDay, effectiveDay } from '../common/utils/bogota-date';

const DAY_MS = 86_400_000;

export interface DueBill {
  year: number;
  month: number;
  dueDay: number;
}

/** Fecha de vencimiento como día de calendario (medianoche UTC). Un 31 cae el último día en meses cortos. */
export function dueDateOf(bill: DueBill): number {
  return Date.UTC(
    bill.year,
    bill.month - 1,
    effectiveDay(bill.dueDay, bill.year, bill.month),
  );
}

function dayNumber(day: CalendarDay): number {
  return Date.UTC(day.year, day.month - 1, day.day);
}

/** Días que faltan para vencer (negativo si ya venció). */
export function daysUntilDue(bill: DueBill, today: CalendarDay): number {
  return Math.round((dueDateOf(bill) - dayNumber(today)) / DAY_MS);
}

export type BillAlert = 'due' | 'overdue' | null;

/**
 * 'due' si vence hoy o dentro de `dueDaysBefore` días; 'overdue' si ya venció; null si falta más.
 * Solo se evalúan pagos sin pagar.
 */
export function classifyBill(
  bill: DueBill,
  today: CalendarDay,
  dueDaysBefore: number,
): BillAlert {
  const left = daysUntilDue(bill, today);
  if (left < 0) return 'overdue';
  return left <= dueDaysBefore ? 'due' : null;
}

export function dueText(daysLeft: number): string {
  if (daysLeft === 0) return 'vence hoy';
  if (daysLeft === 1) return 'vence mañana';
  if (daysLeft > 1) return `vence en ${daysLeft} días`;
  if (daysLeft === -1) return 'venció ayer';
  return `venció hace ${-daysLeft} días`;
}
