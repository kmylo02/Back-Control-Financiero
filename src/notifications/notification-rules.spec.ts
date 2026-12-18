import { classifyBill, daysUntilDue, dueText } from './notification-rules';

const today = { year: 2026, month: 10, day: 15 };

describe('notification-rules', () => {
  it('cuenta los días hasta el vencimiento', () => {
    expect(daysUntilDue({ year: 2026, month: 10, dueDay: 15 }, today)).toBe(0);
    expect(daysUntilDue({ year: 2026, month: 10, dueDay: 18 }, today)).toBe(3);
    expect(daysUntilDue({ year: 2026, month: 10, dueDay: 12 }, today)).toBe(-3);
  });

  it('cruza el cambio de mes y de año', () => {
    const dec = { year: 2026, month: 12, day: 30 };
    expect(daysUntilDue({ year: 2027, month: 1, dueDay: 2 }, dec)).toBe(3);
  });

  it('un 31 cae el último día de un mes corto', () => {
    const d = { year: 2026, month: 11, day: 28 };
    expect(daysUntilDue({ year: 2026, month: 11, dueDay: 31 }, d)).toBe(2);
  });

  it('clasifica según la anticipación elegida', () => {
    const bill = { year: 2026, month: 10, dueDay: 18 };
    expect(classifyBill(bill, today, 3)).toBe('due');
    expect(classifyBill(bill, today, 1)).toBeNull();
    expect(classifyBill({ year: 2026, month: 10, dueDay: 15 }, today, 1)).toBe(
      'due',
    );
    expect(classifyBill({ year: 2026, month: 10, dueDay: 14 }, today, 5)).toBe(
      'overdue',
    );
  });

  it('redacta el plazo', () => {
    expect(dueText(0)).toBe('vence hoy');
    expect(dueText(1)).toBe('vence mañana');
    expect(dueText(3)).toBe('vence en 3 días');
    expect(dueText(-1)).toBe('venció ayer');
    expect(dueText(-4)).toBe('venció hace 4 días');
  });
});
