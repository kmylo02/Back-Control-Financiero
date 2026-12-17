import { Injectable } from '@nestjs/common';
import { ExpensesService } from '../expenses/expenses.service';
import { IncomesService } from '../incomes/incomes.service';
import { BudgetsService } from '../budgets/budgets.service';
import { BillItemsService } from '../bill-items/bill-items.service';
import type { CategoryTotalRow } from '../common/types/aggregate-rows';

@Injectable()
export class ReportsService {
  constructor(
    private expensesService: ExpensesService,
    private incomesService: IncomesService,
    private budgetsService: BudgetsService,
    private billItemsService: BillItemsService,
  ) {}

  async getMonthlySummary(userId: string, year: number, month: number) {
    const [expenses, incomes, byCategoryRaw, agendaPaid, agendaCats, pending] =
      await Promise.all([
        this.expensesService.getTotalByMonth(userId, year, month),
        this.incomesService.getTotalByMonth(userId, year, month),
        this.expensesService.getByCategoryForMonth(userId, year, month),
        this.billItemsService.getTotalPaidByMonth(userId, year, month),
        this.billItemsService.getPaidByCategory(userId, year, month),
        this.billItemsService.getPendingByMonth(userId, year, month),
      ]);

    // Los pagos de agenda pagados cuentan como gasto de su categoría (§9.2).
    const merged = new Map<string, CategoryTotalRow>();
    for (const row of [...byCategoryRaw, ...agendaCats]) {
      const key = row._id.toString();
      const prev = merged.get(key);
      merged.set(
        key,
        prev
          ? {
              ...prev,
              total: prev.total + row.total,
              count: prev.count + row.count,
            }
          : { ...row },
      );
    }
    const byCategory = [...merged.values()].sort((x, y) => y.total - x.total);

    const pendingByCategory = new Map(
      pending.byCategory.map((p) => [p.categoryId, p.total]),
    );
    const totalGastado = expenses + agendaPaid;

    const budgetSummary = await this.budgetsService.getSummary(
      userId,
      year,
      month,
      totalGastado,
      byCategory
        .map((c) => ({
          categoryId: c._id.toString(),
          total: c.total,
          pending: pendingByCategory.get(c._id.toString()) ?? 0,
        }))
        .concat(
          pending.byCategory
            .filter((p) => !merged.has(p.categoryId))
            .map((p) => ({
              categoryId: p.categoryId,
              total: 0,
              pending: p.total,
            })),
        ),
      pending.total,
    );

    return {
      year,
      month,
      totalExpenses: expenses,
      agendaTotalPaid: agendaPaid,
      agendaTotalPending: pending.total,
      totalGastado,
      totalIncomes: incomes,
      balance: incomes - totalGastado,
      byCategory,
      budget: budgetSummary,
    };
  }

  /** Año completo: los gastos de cada mes suman movimientos y pagos de agenda pagados. */
  async getYearlySummary(userId: string, year: number) {
    const [expensesByMonth, incomesByMonth, agendaByMonth] = await Promise.all([
      this.expensesService.getMonthlyTotals(userId, year),
      this.incomesService.getMonthlyTotals(userId, year),
      this.billItemsService.getMonthlyPaidTotals(userId, year),
    ]);

    const months = Array.from({ length: 12 }, (_, i) => i + 1);
    const data = months.map((m) => {
      const movements = expensesByMonth.find((e) => e.month === m)?.total ?? 0;
      const agenda = agendaByMonth.find((e) => e.month === m)?.total ?? 0;
      const inc = incomesByMonth.find((i) => i.month === m)?.total ?? 0;
      const exp = movements + agenda;
      return {
        month: m,
        expenses: exp,
        movementExpenses: movements,
        agendaPaid: agenda,
        incomes: inc,
        balance: inc - exp,
        savingsRate: inc > 0 ? Math.round(((inc - exp) / inc) * 100) : null,
      };
    });

    const totalExpenses = data.reduce((acc, d) => acc + d.expenses, 0);
    const totalIncomes = data.reduce((acc, d) => acc + d.incomes, 0);
    // Promedios sobre los meses con actividad, no sobre 12 (un año en curso no tiene 12 meses).
    const activeMonths = Math.max(
      1,
      data.filter((d) => d.expenses > 0 || d.incomes > 0).length,
    );

    return {
      year,
      months: data,
      totalExpenses,
      totalIncomes,
      balance: totalIncomes - totalExpenses,
      savingsRate:
        totalIncomes > 0
          ? Math.round(((totalIncomes - totalExpenses) / totalIncomes) * 100)
          : null,
      activeMonths,
      averageMonthlyExpense: totalExpenses / activeMonths,
      averageMonthlyIncome: totalIncomes / activeMonths,
    };
  }

  async compareMonths(userId: string, year: number, month: number) {
    const prevMonth = month === 1 ? 12 : month - 1;
    const prevYear = month === 1 ? year - 1 : year;

    const [
      currentExp,
      currentInc,
      currentAgenda,
      prevExp,
      prevInc,
      prevAgenda,
      sameMonthLastYearExp,
      sameMonthLastYearInc,
      sameMonthLastYearAgenda,
    ] = await Promise.all([
      this.expensesService.getTotalByMonth(userId, year, month),
      this.incomesService.getTotalByMonth(userId, year, month),
      this.billItemsService.getTotalPaidByMonth(userId, year, month),
      this.expensesService.getTotalByMonth(userId, prevYear, prevMonth),
      this.incomesService.getTotalByMonth(userId, prevYear, prevMonth),
      this.billItemsService.getTotalPaidByMonth(userId, prevYear, prevMonth),
      this.expensesService.getTotalByMonth(userId, year - 1, month),
      this.incomesService.getTotalByMonth(userId, year - 1, month),
      this.billItemsService.getTotalPaidByMonth(userId, year - 1, month),
    ]);

    const currentTotal = currentExp + currentAgenda;
    const prevTotal = prevExp + prevAgenda;
    const sameYearTotal = sameMonthLastYearExp + sameMonthLastYearAgenda;

    const expVsPrev =
      prevTotal > 0
        ? Math.round(((currentTotal - prevTotal) / prevTotal) * 100)
        : null;
    const expVsLastYear =
      sameYearTotal > 0
        ? Math.round(((currentTotal - sameYearTotal) / sameYearTotal) * 100)
        : null;

    return {
      current: {
        year,
        month,
        expenses: currentExp,
        agendaTotalPaid: currentAgenda,
        totalGastado: currentTotal,
        incomes: currentInc,
        balance: currentInc - currentTotal,
      },
      previousMonth: {
        year: prevYear,
        month: prevMonth,
        expenses: prevExp,
        agendaTotalPaid: prevAgenda,
        totalGastado: prevTotal,
        incomes: prevInc,
      },
      sameMonthLastYear: {
        year: year - 1,
        month,
        expenses: sameMonthLastYearExp,
        agendaTotalPaid: sameMonthLastYearAgenda,
        totalGastado: sameYearTotal,
        incomes: sameMonthLastYearInc,
      },
      changes: {
        expensesVsPreviousMonth: expVsPrev,
        expensesVsLastYear: expVsLastYear,
      },
    };
  }

  async getYearComparison(userId: string, year: number) {
    const [current, previous] = await Promise.all([
      this.getYearlySummary(userId, year),
      this.getYearlySummary(userId, year - 1),
    ]);

    const expChangePercent =
      previous.totalExpenses > 0
        ? Math.round(
            ((current.totalExpenses - previous.totalExpenses) /
              previous.totalExpenses) *
              100,
          )
        : null;

    const incChangePercent =
      previous.totalIncomes > 0
        ? Math.round(
            ((current.totalIncomes - previous.totalIncomes) /
              previous.totalIncomes) *
              100,
          )
        : null;

    return {
      currentYear: current,
      previousYear: previous,
      changes: {
        expensesPercent: expChangePercent,
        incomesPercent: incChangePercent,
      },
    };
  }
}
