/** Día de calendario sin hora. */
export interface CalendarDay {
  year: number;
  month: number;
  day: number;
}

const FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Bogota',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** "Hoy" en Colombia, sin depender de la zona horaria del servidor. */
export function bogotaToday(now: Date = new Date()): CalendarDay {
  const [year, month, day] = FORMAT.format(now).split('-').map(Number);
  return { year, month, day };
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** "2026-10": clave de mes para marcar que algo ya se generó. */
export function monthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

/** Día del mes en que cae una regla: el 31 cae el último día de los meses cortos. */
export function effectiveDay(
  dayOfMonth: number,
  year: number,
  month: number,
): number {
  return Math.min(dayOfMonth, daysInMonth(year, month));
}
