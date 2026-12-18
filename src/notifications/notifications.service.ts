import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Cron } from '@nestjs/schedule';
import { Model, Types } from 'mongoose';
import {
  Notification,
  NotificationDocument,
  NotificationType,
} from './notification.schema';
import {
  DEFAULT_NOTIFICATION_PREFS,
  NotificationPreference,
  NotificationPreferenceDocument,
  NotificationPrefs,
} from './notification-preference.schema';
import { UpdateNotificationPreferencesDto } from './dto/notification-preferences.dto';
import { classifyBill, daysUntilDue, dueText } from './notification-rules';
import {
  Recurring,
  RecurringDocument,
  RecurringMode,
} from '../recurring/recurring.schema';
import {
  BillItem,
  BillItemDocument,
  BillStatus,
} from '../bill-items/bill-item.schema';
import { ReportsService } from '../reports/reports.service';
import { UsersService } from '../users/users.service';
import { MailSender } from '../mail/mail.port';
import { notificationCopyMail } from '../mail/mail.templates';
import { appUrl } from '../config/app-config';
import {
  CalendarDay,
  bogotaToday,
  monthKey,
} from '../common/utils/bogota-date';

const BATCH = 200;
const MAX_LIST = 100;

const money = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0,
});

export interface NotificationInput {
  type: NotificationType;
  title: string;
  message: string;
  link?: string | null;
  /** Con clave, la misma alerta no se crea dos veces para el mismo usuario. */
  dedupeKey?: string;
  metadata?: Record<string, unknown>;
}

/** Máximo de correos por persona en una corrida; el resto queda solo en la app. */
const MAX_EMAILS_PER_RUN = 5;

interface Ctx {
  prefs: NotificationPrefs;
  recipient: Recipient;
  /** Correos que aún se pueden enviar en esta corrida. */
  mailLeft?: { left: number };
}

interface Recipient {
  name: string;
  email: string;
}

export interface NotificationView {
  _id: string;
  type: NotificationType;
  title: string;
  message: string;
  link: string | null;
  read: boolean;
  readAt: Date | null;
  createdAt: Date;
}

export interface DailyResult {
  users: number;
  created: number;
  failed: number;
}

/** Solo rutas internas de la web: empieza con una sola "/" y sin esquema ni barra invertida. */
function safeLink(link: string | null | undefined): link is string {
  return !!link && /^\/(?!\/)[^:\\\s]*$/.test(link);
}

function toView(n: NotificationDocument): NotificationView {
  return {
    _id: String(n._id),
    type: n.type,
    title: n.title,
    message: n.message,
    link: n.link ?? null,
    read: n.read,
    readAt: n.readAt ?? null,
    createdAt: (n as unknown as { createdAt: Date }).createdAt,
  };
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @InjectModel(Notification.name)
    private notifModel: Model<NotificationDocument>,
    @InjectModel(NotificationPreference.name)
    private prefModel: Model<NotificationPreferenceDocument>,
    @InjectModel(Recurring.name)
    private recurringModel: Model<RecurringDocument>,
    @InjectModel(BillItem.name)
    private billModel: Model<BillItemDocument>,
    private reportsService: ReportsService,
    private usersService: UsersService,
    private mail: MailSender,
    private config: ConfigService,
  ) {}

  // ── Lectura ─────────────────────────────────────────────────────────
  async findAll(
    userId: string,
    filter: 'all' | 'unread' = 'all',
  ): Promise<NotificationView[]> {
    const docs = await this.notifModel
      .find({
        userId: new Types.ObjectId(userId),
        ...(filter === 'unread' ? { read: false } : {}),
      })
      .sort({ createdAt: -1 })
      .limit(MAX_LIST)
      .exec();
    return docs.map(toView);
  }

  async countUnread(userId: string): Promise<number> {
    return this.notifModel
      .countDocuments({ userId: new Types.ObjectId(userId), read: false })
      .exec();
  }

  async markRead(userId: string, id: string): Promise<void> {
    const res = await this.notifModel
      .updateOne(
        { _id: new Types.ObjectId(id), userId: new Types.ObjectId(userId) },
        [
          {
            $set: {
              read: true,
              readAt: { $ifNull: ['$readAt', new Date()] },
            },
          },
        ],
        { updatePipeline: true },
      )
      .exec();
    if (res.matchedCount === 0) {
      throw new NotFoundException('Notificación no encontrada');
    }
  }

  async markAllRead(userId: string): Promise<{ updated: number }> {
    const res = await this.notifModel
      .updateMany(
        { userId: new Types.ObjectId(userId), read: false },
        { $set: { read: true, readAt: new Date() } },
      )
      .exec();
    return { updated: res.modifiedCount };
  }

  // ── Preferencias ────────────────────────────────────────────────────
  async getPreferences(userId: string): Promise<NotificationPrefs> {
    const doc = await this.prefModel
      .findOne({ userId: new Types.ObjectId(userId) })
      .lean()
      .exec();
    return {
      due: doc?.due ?? DEFAULT_NOTIFICATION_PREFS.due,
      overdue: doc?.overdue ?? DEFAULT_NOTIFICATION_PREFS.overdue,
      budget: doc?.budget ?? DEFAULT_NOTIFICATION_PREFS.budget,
      recurring: doc?.recurring ?? DEFAULT_NOTIFICATION_PREFS.recurring,
      email: doc?.email ?? DEFAULT_NOTIFICATION_PREFS.email,
      dueDaysBefore:
        doc?.dueDaysBefore ?? DEFAULT_NOTIFICATION_PREFS.dueDaysBefore,
    };
  }

  async updatePreferences(
    userId: string,
    dto: UpdateNotificationPreferencesDto,
  ): Promise<NotificationPrefs> {
    const $set: Record<string, unknown> = {};
    for (const key of [
      'due',
      'overdue',
      'budget',
      'recurring',
      'email',
      'dueDaysBefore',
    ] as const) {
      if (dto[key] !== undefined) $set[key] = dto[key];
    }
    if (Object.keys($set).length === 0) return this.getPreferences(userId);
    const filter = { userId: new Types.ObjectId(userId) };
    const run = () =>
      this.prefModel
        .updateOne(
          filter,
          { $set, $setOnInsert: { userId: filter.userId } },
          { upsert: true, runValidators: true },
        )
        .exec();
    try {
      await run();
    } catch (e) {
      // Dos guardados a la vez del primer registro: el segundo se aplica sobre el creado.
      if ((e as { code?: number }).code !== 11000) throw e;
      await run();
    }
    return this.getPreferences(userId);
  }

  // ── Creación ────────────────────────────────────────────────────────
  /**
   * Crea el aviso (una sola vez si trae `dedupeKey`) y, si la persona activó la copia por
   * correo, la envía. Devuelve true si se creó uno nuevo.
   */
  async emit(
    userId: string,
    input: NotificationInput,
    ctx?: Ctx,
  ): Promise<boolean> {
    const owner = new Types.ObjectId(userId);
    const base = {
      type: input.type,
      title: input.title,
      message: input.message,
      link: safeLink(input.link) ? input.link : null,
      read: false,
      readAt: null,
      metadata: input.metadata ?? null,
    };
    let created: boolean;
    try {
      if (input.dedupeKey) {
        const res = await this.notifModel
          .updateOne(
            { userId: owner, dedupeKey: input.dedupeKey },
            { $setOnInsert: { ...base, userId: owner } },
            { upsert: true },
          )
          .exec();
        created = res.upsertedCount > 0;
      } else {
        await this.notifModel.create({ ...base, userId: owner });
        created = true;
      }
    } catch (e) {
      if ((e as { code?: number }).code === 11000) return false;
      throw e;
    }
    if (created) await this.sendCopy(userId, input, ctx);
    return created;
  }

  /** La copia por correo es un extra: si falla, el aviso en la app ya existe. */
  private async sendCopy(
    userId: string,
    input: NotificationInput,
    ctx?: Ctx,
  ): Promise<void> {
    try {
      const prefs = ctx?.prefs ?? (await this.getPreferences(userId));
      if (!prefs.email) return;
      let recipient = ctx?.recipient;
      if (!recipient) {
        const user = await this.usersService.findActiveById(userId);
        if (!user) return;
        recipient = { name: user.name, email: user.email };
      }
      if (ctx?.mailLeft) {
        if (ctx.mailLeft.left <= 0) return;
        ctx.mailLeft.left--;
      }
      const link = safeLink(input.link)
        ? `${appUrl(this.config)}${input.link}`
        : null;
      // El correo no repite el detalle: el nombre de un pago lo escribe el usuario y la
      // dirección de correo no está verificada. El detalle se ve dentro de la app.
      await this.mail.send(
        notificationCopyMail(
          recipient.email,
          recipient.name,
          input.title,
          'Tienes un aviso nuevo. Ábrelo en la app para ver el detalle.',
          link,
        ),
      );
    } catch {
      // Sin datos personales en el registro: solo el hecho de que falló.
      this.logger.warn('No se pudo enviar la copia de una notificación.');
    }
  }

  /** Aviso de acceso con huella activado en un dispositivo nuevo (siempre se crea). */
  async notifyNewDevice(userId: string, deviceName: string): Promise<void> {
    await this.emit(userId, {
      type: NotificationType.NEW_DEVICE,
      title: 'Nuevo dispositivo con acceso por huella',
      message: `Se activó el acceso con huella en ${deviceName || 'un dispositivo nuevo'}. Si no fuiste tú, cambia tu contraseña.`,
      link: null,
    });
  }

  // ── Tarea diaria ────────────────────────────────────────────────────
  /** 7:00 hora de Bogotá, después de generar los recurrentes (6:00). */
  @Cron('0 7 * * *', { timeZone: 'America/Bogota' })
  async handleDailyCron(): Promise<void> {
    try {
      if (!(await this.claimDailyRun())) return;
      const r = await this.runDaily();
      this.logger.log(
        `Notificaciones: ${r.created} nuevas, ${r.users} usuarios, ${r.failed} fallos`,
      );
    } catch {
      this.logger.error('Falló la tarea diaria de notificaciones.');
    }
  }

  /** Una sola instancia hace la corrida de cada día (reclamo atómico por fecha de Bogotá). */
  private async claimDailyRun(): Promise<boolean> {
    const today = bogotaToday();
    const key = `notifications-daily:${monthKey(today.year, today.month)}-${String(today.day).padStart(2, '0')}`;
    const res = await this.notifModel.db
      .collection<{ _id: string; at: Date }>('jobLocks')
      .updateOne(
        { _id: key },
        { $setOnInsert: { at: new Date() } },
        {
          upsert: true,
        },
      );
    return res.upsertedCount > 0;
  }

  /** Idempotente: cada alerta lleva una clave, así que correrla dos veces no duplica nada. */
  async runDaily(now: Date = new Date()): Promise<DailyResult> {
    const today = bogotaToday(now);
    const result: DailyResult = { users: 0, created: 0, failed: 0 };
    let after: string | null = null;
    for (;;) {
      const batch = await this.usersService.listActiveBatch(after, BATCH);
      if (batch.length === 0) break;
      for (const user of batch) {
        result.users++;
        try {
          result.created += await this.processUser(
            String(user._id),
            { name: user.name, email: user.email },
            today,
          );
        } catch {
          result.failed++;
          this.logger.warn('Falló el chequeo de notificaciones de un usuario.');
        }
      }
      after = String(batch[batch.length - 1]._id);
      if (batch.length < BATCH) break;
    }
    return result;
  }

  private async processUser(
    userId: string,
    recipient: Recipient,
    today: CalendarDay,
  ): Promise<number> {
    const prefs = await this.getPreferences(userId);
    const ctx: Ctx = {
      prefs,
      recipient,
      mailLeft: { left: MAX_EMAILS_PER_RUN },
    };
    let created = 0;
    const count = (ok: boolean) => {
      if (ok) created++;
    };
    // Cada bloque falla por separado: un problema en presupuesto no frena los vencimientos.
    const steps: Promise<void>[] = [];
    if (prefs.due || prefs.overdue) {
      steps.push(
        this.checkBills(userId, today, prefs, ctx).then((n) => {
          created += n;
        }),
      );
    }
    if (prefs.budget) {
      steps.push(this.checkBudget(userId, today, ctx).then(count));
    }
    if (prefs.recurring) {
      steps.push(this.checkRecurringGenerated(userId, today, ctx).then(count));
    }
    const outcomes = await Promise.allSettled(steps);
    for (const o of outcomes) {
      if (o.status === 'rejected') {
        this.logger.warn('Falló un chequeo de notificaciones de un usuario.');
      }
    }
    if (outcomes.every((o) => o.status === 'rejected') && outcomes.length > 0) {
      throw new Error('Todos los chequeos fallaron');
    }
    return created;
  }

  /** Pagos próximos y vencidos del mes anterior, el actual y el siguiente. */
  private async checkBills(
    userId: string,
    today: CalendarDay,
    prefs: NotificationPrefs,
    ctx: Ctx,
  ): Promise<number> {
    const months = [-1, 0, 1].map((d) => {
      const date = new Date(Date.UTC(today.year, today.month - 1 + d, 1));
      return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 };
    });
    const bills = await this.billModel
      .find({
        userId: new Types.ObjectId(userId),
        status: BillStatus.PENDING,
        $or: months,
      })
      .select('name amount dueDay year month')
      .lean()
      .exec();
    let created = 0;
    for (const bill of bills) {
      const kind = classifyBill(bill, today, prefs.dueDaysBefore);
      if (!kind || (kind === 'due' ? !prefs.due : !prefs.overdue)) continue;
      const id = String(bill._id);
      const text = dueText(daysUntilDue(bill, today));
      const ok = await this.emit(
        userId,
        {
          type:
            kind === 'due'
              ? NotificationType.PAYMENT_DUE
              : NotificationType.PAYMENT_OVERDUE,
          title: kind === 'due' ? 'Pago próximo' : 'Pago vencido',
          message: `"${bill.name}" por ${money.format(bill.amount)} ${text}.`,
          link: '/agenda',
          dedupeKey: `${kind}:${id}`,
          metadata: { billId: id },
        },
        ctx,
      );
      if (ok) created++;
    }
    return created;
  }

  /**
   * Presupuesto al 80 % y excedido, una vez al mes cada uno. Usa el mismo resumen que la
   * pantalla de Presupuesto: movimientos + pagos de agenda pagados.
   */
  private async checkBudget(
    userId: string,
    today: CalendarDay,
    ctx: Ctx,
  ): Promise<boolean> {
    const monthly = await this.reportsService.getMonthlySummary(
      userId,
      today.year,
      today.month,
    );
    const summary = monthly.budget;
    if (!summary.budget || summary.usagePercent === null) return false;
    const key = monthKey(today.year, today.month);
    const limit = money.format(summary.budget.totalLimit);
    // Se decide con los montos, no con el porcentaje redondeado (99,6 % no es "excedido").
    const spent = summary.totalSpent;
    const cap = summary.budget.totalLimit;
    if (spent > 0 && spent >= cap) {
      return this.emit(
        userId,
        {
          type: NotificationType.BUDGET_EXCEEDED,
          title: 'Presupuesto excedido',
          message: `Llevas ${money.format(summary.totalSpent)} de ${limit} este mes.`,
          link: '/budgets',
          dedupeKey: `budget-exceeded:${key}`,
          metadata: { usagePercent: summary.usagePercent },
        },
        ctx,
      );
    }
    if (spent * 100 >= 80 * cap) {
      return this.emit(
        userId,
        {
          type: NotificationType.BUDGET_WARNING,
          title: 'Alerta de presupuesto',
          message: `Has usado el ${summary.usagePercent}% de tu presupuesto de ${limit}.`,
          link: '/budgets',
          dedupeKey: `budget-warning:${key}`,
          metadata: { usagePercent: summary.usagePercent },
        },
        ctx,
      );
    }
    return false;
  }

  /** Un resumen al día de los pagos que las reglas recurrentes generaron hoy. */
  private async checkRecurringGenerated(
    userId: string,
    today: CalendarDay,
    ctx: Ctx,
  ): Promise<boolean> {
    // Inicio del día en Bogotá (UTC-5).
    const dayStart = new Date(
      Date.UTC(today.year, today.month - 1, today.day, 5),
    );
    const bills = await this.billModel
      .find({
        userId: new Types.ObjectId(userId),
        recurringId: { $exists: true },
        createdAt: { $gte: dayStart },
      })
      .select('recurringId')
      .lean()
      .exec();
    // Las reglas de plantilla ya avisan con "Ajusta el monto": no se cuentan dos veces.
    const templateIds = new Set(
      (
        await this.recurringModel
          .find({
            _id: {
              $in: bills.flatMap((b) => (b.recurringId ? [b.recurringId] : [])),
            },
            mode: RecurringMode.TEMPLATE,
          })
          .select('_id')
          .lean()
          .exec()
      ).map((r) => String(r._id)),
    );
    const generated = bills.filter(
      (b) => !templateIds.has(String(b.recurringId)),
    ).length;
    if (generated === 0) return false;
    const date = `${monthKey(today.year, today.month)}-${String(today.day).padStart(2, '0')}`;
    return this.emit(
      userId,
      {
        type: NotificationType.RECURRING_GENERATED,
        title: 'Pagos recurrentes generados',
        message:
          generated === 1
            ? 'Se agregó 1 pago recurrente a tu agenda de este mes.'
            : `Se agregaron ${generated} pagos recurrentes a tu agenda de este mes.`,
        link: '/agenda',
        dedupeKey: `recurring-generated:${date}`,
        metadata: { count: generated },
      },
      ctx,
    );
  }
}
