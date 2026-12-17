import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Cron } from '@nestjs/schedule';
import { Model, Types } from 'mongoose';
import {
  Notification,
  NotificationDocument,
  NotificationType,
} from './notification.schema';
import { ExpensesService } from '../expenses/expenses.service';
import { BudgetsService } from '../budgets/budgets.service';
import { RecurringService } from '../recurring/recurring.service';

@Injectable()
export class NotificationsService {
  constructor(
    @InjectModel(Notification.name)
    private notifModel: Model<NotificationDocument>,
    private expensesService: ExpensesService,
    private budgetsService: BudgetsService,
    private recurringService: RecurringService,
  ) {}

  async findAll(userId: string): Promise<NotificationDocument[]> {
    return this.notifModel
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ createdAt: -1 })
      .limit(50)
      .exec();
  }

  async markRead(userId: string, id: string): Promise<void> {
    if (!Types.ObjectId.isValid(id)) return;
    await this.notifModel
      .updateOne(
        { _id: new Types.ObjectId(id), userId: new Types.ObjectId(userId) },
        { read: true },
      )
      .exec();
  }

  async markAllRead(userId: string): Promise<void> {
    await this.notifModel
      .updateMany(
        { userId: new Types.ObjectId(userId), read: false },
        { read: true },
      )
      .exec();
  }

  async countUnread(userId: string): Promise<number> {
    return this.notifModel
      .countDocuments({ userId: new Types.ObjectId(userId), read: false })
      .exec();
  }

  private async create(
    userId: string,
    type: NotificationType,
    title: string,
    message: string,
    metadata?: Record<string, unknown>,
  ): Promise<void> {
    await this.notifModel.create({
      userId: new Types.ObjectId(userId),
      type,
      title,
      message,
      metadata: metadata ?? null,
    });
  }

  // TODO(Fase 8): reemplazar por la tarea diaria en America/Bogota que recorre los usuarios.
  // Hasta ahora este cron no hacía nada: llamaba findByYear('*'), que siempre fallaba y se ignoraba.
  @Cron('0 9 * * *')
  checkBudgetAlerts(): void {
    // Sin implementación todavía.
  }

  // Llamado desde un job externo o manualmente para un usuario específico
  async checkUserBudget(userId: string): Promise<void> {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth() + 1;

    const totalSpent = await this.expensesService.getTotalByMonth(
      userId,
      year,
      month,
    );
    const byCat = await this.expensesService.getByCategoryForMonth(
      userId,
      year,
      month,
    );
    const byCatMapped = byCat.map((c) => ({
      categoryId: c._id.toString(),
      total: c.total,
    }));

    const summary = await this.budgetsService.getSummary(
      userId,
      year,
      month,
      totalSpent,
      byCatMapped,
    );

    if (!summary.budget) return;

    if (summary.usagePercent !== null && summary.usagePercent >= 100) {
      await this.create(
        userId,
        NotificationType.BUDGET_EXCEEDED,
        'Presupuesto excedido',
        `Has superado tu presupuesto mensual. Gastado: ${totalSpent.toLocaleString()} / ${summary.budget.totalLimit.toLocaleString()}`,
        { usagePercent: summary.usagePercent },
      );
    } else if (summary.usagePercent !== null && summary.usagePercent >= 80) {
      await this.create(
        userId,
        NotificationType.BUDGET_WARNING,
        'Alerta de presupuesto',
        `Has usado el ${summary.usagePercent}% de tu presupuesto mensual.`,
        { usagePercent: summary.usagePercent },
      );
    }
  }

  // Cron: el día 28 de cada mes — avisa sobre recurrentes pendientes
  // TODO(Fase 8): recorrer los usuarios activos y llamar notifyUserPendingRecurring.
  @Cron('0 10 28 * *')
  notifyPendingRecurring(): void {
    // Sin implementación todavía.
  }

  async notifyUserPendingRecurring(userId: string): Promise<void> {
    const pending =
      await this.recurringService.getPendingForCurrentMonth(userId);
    if (pending.length === 0) return;

    await this.create(
      userId,
      NotificationType.RECURRING_PENDING,
      'Gastos recurrentes pendientes',
      `Tienes ${pending.length} gasto(s) recurrente(s) pendiente(s) de confirmar este mes.`,
      { count: pending.length },
    );
  }

  // Cron: el último día del mes a las 8pm — resumen mensual
  // TODO(Fase 8): solo el último día real del mes, recorrer los usuarios y llamar
  // sendUserMonthlySummary.
  @Cron('0 20 28-31 * *')
  sendMonthlySummary(): void {
    // Sin implementación todavía.
  }

  async sendUserMonthlySummary(
    userId: string,
    year: number,
    month: number,
  ): Promise<void> {
    await this.create(
      userId,
      NotificationType.MONTHLY_SUMMARY,
      'Resumen mensual disponible',
      `Tu resumen del mes está listo. Revisa tus gastos e ingresos del período.`,
      { year, month },
    );
  }
}
