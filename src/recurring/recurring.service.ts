import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Cron } from '@nestjs/schedule';
import { Model, Types } from 'mongoose';
import {
  Recurring,
  RecurringDocument,
  RecurringMode,
  RecurringType,
} from './recurring.schema';
import { Expense, ExpenseDocument } from '../expenses/expense.schema';
import { ExpenseMode } from '../expenses/expense.schema';
import { Income, IncomeDocument } from '../incomes/income.schema';
import {
  BillItem,
  BillItemDocument,
  BillStatus,
} from '../bill-items/bill-item.schema';
import {
  NotificationPreference,
  NotificationPreferenceDocument,
} from '../notifications/notification-preference.schema';
import {
  Notification,
  NotificationDocument,
  NotificationType,
} from '../notifications/notification.schema';
import { CategoriesService } from '../categories/categories.service';
import { CreateRecurringDto } from './dto/create-recurring.dto';
import {
  bogotaToday,
  effectiveDay,
  monthKey,
} from '../common/utils/bogota-date';

export interface DailyRunResult {
  bills: number;
  incomes: number;
  notifications: number;
  skipped: number;
  failed: number;
}

const CATEGORY_FIELDS = 'name icon color';

@Injectable()
export class RecurringService {
  private readonly logger = new Logger(RecurringService.name);

  constructor(
    @InjectModel(Recurring.name)
    private recurringModel: Model<RecurringDocument>,
    @InjectModel(Expense.name) private expenseModel: Model<ExpenseDocument>,
    @InjectModel(Income.name) private incomeModel: Model<IncomeDocument>,
    @InjectModel(BillItem.name) private billModel: Model<BillItemDocument>,
    @InjectModel(Notification.name)
    private notifModel: Model<NotificationDocument>,
    @InjectModel(NotificationPreference.name)
    private prefModel: Model<NotificationPreferenceDocument>,
    private readonly categories: CategoriesService,
  ) {}

  private static kind(type: RecurringType): 'expense' | 'income' {
    return type === RecurringType.INCOME ? 'income' : 'expense';
  }

  async create(
    userId: string,
    dto: CreateRecurringDto,
  ): Promise<RecurringDocument> {
    const type = dto.type ?? RecurringType.EXPENSE;
    await this.categories.assertUsable(
      userId,
      dto.categoryId,
      RecurringService.kind(type),
    );
    const recurring = new this.recurringModel({
      ...dto,
      userId: new Types.ObjectId(userId),
      categoryId: new Types.ObjectId(dto.categoryId),
    });
    const saved = await recurring.save();
    return saved.populate('categoryId', CATEGORY_FIELDS);
  }

  async findAll(userId: string): Promise<RecurringDocument[]> {
    return this.recurringModel
      .find({ userId: new Types.ObjectId(userId) })
      .populate('categoryId', CATEGORY_FIELDS)
      .sort({ name: 1 })
      .exec();
  }

  async findOne(userId: string, id: string): Promise<RecurringDocument> {
    const rec = await this.recurringModel
      .findOne({
        _id: new Types.ObjectId(id),
        userId: new Types.ObjectId(userId),
      })
      .populate('categoryId', CATEGORY_FIELDS)
      .exec();
    if (!rec) throw new NotFoundException('Recurrente no encontrado');
    return rec;
  }

  /**
   * Edita la regla. Solo cambia lo que se genere de aquí en adelante:
   * los pagos ya generados en la agenda no se tocan.
   */
  async update(
    userId: string,
    id: string,
    dto: Partial<CreateRecurringDto>,
  ): Promise<RecurringDocument> {
    const filter = {
      _id: new Types.ObjectId(id),
      userId: new Types.ObjectId(userId),
    };
    const current = await this.recurringModel
      .findOne(filter)
      .select('type categoryId')
      .lean()
      .exec();
    if (!current) throw new NotFoundException('Recurrente no encontrado');

    const type = dto.type ?? current.type;
    const categoryId = dto.categoryId ?? String(current.categoryId);
    // Se valida si cambia la categoría o el tipo; una regla conserva su categoría aunque ya esté inactiva.
    if (String(current.categoryId) !== categoryId || type !== current.type) {
      await this.categories.assertUsable(
        userId,
        categoryId,
        RecurringService.kind(type),
      );
    }

    const update: Record<string, unknown> = { ...dto };
    if (dto.categoryId) update.categoryId = new Types.ObjectId(dto.categoryId);

    const rec = await this.recurringModel
      .findOneAndUpdate(filter, update, { returnDocument: 'after' })
      .populate('categoryId', CATEGORY_FIELDS)
      .exec();
    if (!rec) throw new NotFoundException('Recurrente no encontrado');
    return rec;
  }

  /** Pausa o reactiva. Las reglas no se borran desde la app. */
  async setStatus(
    userId: string,
    id: string,
    isActive: boolean,
  ): Promise<RecurringDocument> {
    const rec = await this.recurringModel
      .findOneAndUpdate(
        {
          _id: new Types.ObjectId(id),
          userId: new Types.ObjectId(userId),
        },
        { isActive },
        { returnDocument: 'after' },
      )
      .populate('categoryId', CATEGORY_FIELDS)
      .exec();
    if (!rec) throw new NotFoundException('Recurrente no encontrado');
    return rec;
  }

  /** Confirma un recurrente manual o de plantilla en el mes actual (con el monto ajustado). */
  async activate(
    userId: string,
    id: string,
    amount?: number,
  ): Promise<ExpenseDocument | IncomeDocument> {
    const rec = await this.recurringModel
      .findOne({
        _id: new Types.ObjectId(id),
        userId: new Types.ObjectId(userId),
      })
      .exec();
    if (!rec) throw new NotFoundException('Recurrente no encontrado');
    if (!rec.isActive) {
      throw new BadRequestException(
        'Esta regla está pausada. Actívala para registrarla.',
      );
    }

    const today = bogotaToday();
    const key = monthKey(today.year, today.month);
    // Reclama el mes de forma atómica: dos confirmaciones seguidas no duplican.
    const claimed = await this.recurringModel
      .findOneAndUpdate(
        { _id: rec._id, isActive: true, lastGeneratedKey: { $ne: key } },
        { lastGeneratedKey: key, lastGeneratedAt: new Date() },
        { returnDocument: 'after' },
      )
      .exec();
    if (!claimed) {
      throw new BadRequestException('Este recurrente ya se registró este mes.');
    }

    const day = effectiveDay(rec.dayOfMonth, today.year, today.month);
    const date = new Date(Date.UTC(today.year, today.month - 1, day));
    const finalAmount = amount ?? rec.amount;
    try {
      if (rec.type === RecurringType.EXPENSE) {
        return await this.expenseModel.create({
          userId: rec.userId,
          amount: finalAmount,
          description: rec.name,
          date,
          categoryId: rec.categoryId,
          mode:
            rec.mode === RecurringMode.AUTO
              ? ExpenseMode.AUTO
              : ExpenseMode.TEMPLATE,
          recurringId: rec._id,
          isRecurring: true,
          notes: rec.notes,
        });
      }
      return await this.incomeModel.create({
        userId: rec.userId,
        amount: finalAmount,
        description: rec.name,
        date,
        categoryId: rec.categoryId,
        isRecurring: true,
        notes: rec.notes,
      });
    } catch (e) {
      await this.release(rec, key);
      throw e;
    }
  }

  /** Quita la reclamación del mes si la generación falló, para poder reintentar. */
  private async release(rec: RecurringDocument, key: string): Promise<void> {
    await this.recurringModel
      .updateOne(
        { _id: rec._id, lastGeneratedKey: key },
        {
          $set: {
            lastGeneratedKey: rec.lastGeneratedKey ?? '',
            lastGeneratedAt: rec.lastGeneratedAt,
          },
        },
      )
      .exec();
  }

  /** Ids de reglas pausadas: "Traer recurrentes" no debe copiar sus pagos. */
  async pausedIds(userId: string): Promise<Types.ObjectId[]> {
    const rows = await this.recurringModel
      .find({ userId: new Types.ObjectId(userId), isActive: false })
      .select('_id')
      .lean()
      .exec();
    return rows.map((r) => r._id);
  }

  /**
   * "Repetir cada mes" en la agenda: crea la regla (modo automático) si aún no existe
   * una de gasto con ese nombre. Devuelve el id de la regla, o null si no se pudo crear
   * (por ejemplo, un pago sin categoría).
   */
  async ensureFromBill(
    userId: string,
    bill: {
      name: string;
      amount: number;
      categoryId?: string | null;
      day: number;
      year: number;
      month: number;
    },
  ): Promise<Types.ObjectId | null> {
    if (!bill.categoryId) return null;
    const uid = new Types.ObjectId(userId);
    const name = bill.name.trim();
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Un solo upsert: dos peticiones simultáneas ("Repetir cada mes" dos veces) no crean dos reglas.
    const rule = await this.recurringModel
      .findOneAndUpdate(
        {
          userId: uid,
          type: RecurringType.EXPENSE,
          name: { $regex: `^${escaped}$`, $options: 'i' },
        },
        {
          $setOnInsert: {
            name,
            amount: bill.amount,
            categoryId: new Types.ObjectId(bill.categoryId),
            mode: RecurringMode.AUTO,
            dayOfMonth: bill.day,
            isActive: true,
            // Este mes ya existe el pago que la originó: la tarea diaria no lo duplica.
            lastGeneratedKey: monthKey(bill.year, bill.month),
            lastGeneratedAt: new Date(),
          },
        },
        { upsert: true, returnDocument: 'after' },
      )
      .select('_id')
      .lean()
      .exec();
    return rule?._id ?? null;
  }

  /** Tarea diaria (6:00, hora de Colombia): genera lo que toca de las reglas activas. */
  @Cron('0 6 * * *', { timeZone: 'America/Bogota' })
  async handleDailyCron(): Promise<void> {
    try {
      const r = await this.runDaily();
      this.logger.log(
        `Recurrentes: ${r.bills} pagos, ${r.incomes} ingresos, ${r.notifications} avisos, ${r.failed} fallos`,
      );
    } catch (e) {
      this.logger.error('Falló la tarea diaria de recurrentes', e as Error);
    }
  }

  /**
   * Procesa las reglas activas cuyo día ya llegó en el mes actual y que aún no se
   * generaron (también recupera días en que el servidor estuvo apagado).
   */
  async runDaily(now: Date = new Date()): Promise<DailyRunResult> {
    const today = bogotaToday(now);
    const key = monthKey(today.year, today.month);
    const result: DailyRunResult = {
      bills: 0,
      incomes: 0,
      notifications: 0,
      skipped: 0,
      failed: 0,
    };

    const cursor = this.recurringModel
      .find({ isActive: true, lastGeneratedKey: { $ne: key } })
      .cursor();
    for await (const rec of cursor) {
      if (effectiveDay(rec.dayOfMonth, today.year, today.month) > today.day) {
        continue;
      }
      try {
        await this.generate(rec, today.year, today.month, key, result);
      } catch (e) {
        result.failed++;
        this.logger.error(
          `No se pudo generar el recurrente ${String(rec._id)}`,
          e as Error,
        );
      }
    }
    return result;
  }

  private async generate(
    rec: RecurringDocument,
    year: number,
    month: number,
    key: string,
    result: DailyRunResult,
  ): Promise<void> {
    const isExpense = rec.type === RecurringType.EXPENSE;

    // Manual (y plantilla de ingresos): solo se avisa; el usuario lo confirma.
    const onlyNotify =
      rec.mode === RecurringMode.MANUAL ||
      (rec.mode === RecurringMode.TEMPLATE && !isExpense);
    if (onlyNotify) {
      if (await this.notifyOnce(rec, key, false)) result.notifications++;
      else result.skipped++;
      return;
    }

    // Reclamo atómico del mes: si otro proceso ya la tomó, no se duplica.
    const claimed = await this.recurringModel
      .findOneAndUpdate(
        { _id: rec._id, isActive: true, lastGeneratedKey: { $ne: key } },
        { lastGeneratedKey: key, lastGeneratedAt: new Date() },
        { returnDocument: 'before' },
      )
      .exec();
    if (!claimed) {
      result.skipped++;
      return;
    }

    let createdBill = false;
    try {
      const day = effectiveDay(rec.dayOfMonth, year, month);
      if (isExpense) {
        const created = await this.createBill(rec, year, month, day);
        createdBill = created;
        if (created) result.bills++;
        else result.skipped++;
      } else {
        await this.incomeModel.create({
          userId: rec.userId,
          amount: rec.amount,
          description: rec.name,
          date: new Date(Date.UTC(year, month - 1, day)),
          categoryId: rec.categoryId,
          isRecurring: true,
          notes: rec.notes,
        });
        result.incomes++;
      }
    } catch (e) {
      // Se devuelve el reclamo para reintentar mañana.
      await this.recurringModel
        .updateOne(
          { _id: rec._id, lastGeneratedKey: key },
          {
            $set: {
              lastGeneratedKey: claimed.lastGeneratedKey ?? '',
              lastGeneratedAt: claimed.lastGeneratedAt,
            },
          },
        )
        .exec();
      throw e;
    }

    // El aviso va aparte: si falla, el pago ya creado se conserva y se reintenta mañana.
    if (createdBill && rec.mode === RecurringMode.TEMPLATE) {
      try {
        if (await this.notifyOnce(rec, key, true)) result.notifications++;
      } catch (e) {
        this.logger.error(
          `No se pudo avisar del recurrente ${String(rec._id)}`,
          e as Error,
        );
      }
    }
  }

  /** Crea el pago en la agenda; false si ya existía (por la regla o uno igual puesto a mano). */
  private async createBill(
    rec: RecurringDocument,
    year: number,
    month: number,
    day: number,
  ): Promise<boolean> {
    const escaped = rec.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const duplicate = await this.billModel
      .exists({
        userId: rec.userId,
        year,
        month,
        $or: [
          { recurringId: rec._id },
          {
            dueDay: day,
            name: { $regex: `^${escaped}$`, $options: 'i' },
          },
        ],
      })
      .exec();
    if (duplicate) return false;

    const res = await this.billModel
      .updateOne(
        { userId: rec.userId, recurringId: rec._id, year, month },
        {
          $setOnInsert: {
            name: rec.name,
            amount: rec.amount,
            categoryId: rec.categoryId,
            dueDay: day,
            preferredDay: rec.dayOfMonth,
            status: BillStatus.PENDING,
            isRecurring: true,
            notes: rec.notes,
          },
        },
        { upsert: true },
      )
      .exec();
    return res.upsertedCount > 0;
  }

  /** Un solo aviso por regla y mes. */
  private async notifyOnce(
    rec: RecurringDocument,
    key: string,
    adjust: boolean,
  ): Promise<boolean> {
    const claimed = await this.recurringModel
      .findOneAndUpdate(
        { _id: rec._id, lastNotifiedKey: { $ne: key } },
        { lastNotifiedKey: key },
      )
      .exec();
    if (!claimed) return false;
    try {
      await this.createNotification(rec, key, adjust);
    } catch (e) {
      // Se devuelve el reclamo para reintentar el aviso mañana.
      await this.recurringModel
        .updateOne(
          { _id: rec._id, lastNotifiedKey: key },
          { $set: { lastNotifiedKey: claimed.lastNotifiedKey ?? '' } },
        )
        .exec();
      throw e;
    }
    return true;
  }

  private async createNotification(
    rec: RecurringDocument,
    key: string,
    adjust: boolean,
  ): Promise<void> {
    // Si la persona apagó los avisos de recurrentes, no se crea (el reclamo del mes se conserva).
    const pref = await this.prefModel
      .findOne({ userId: rec.userId })
      .select('recurring')
      .lean()
      .exec();
    if (pref && pref.recurring === false) return;
    await this.notifModel.create({
      userId: rec.userId,
      link: '/recurring',
      type: NotificationType.RECURRING_PENDING,
      title: adjust ? 'Ajusta el monto de un pago' : 'Recurrente pendiente',
      message: adjust
        ? `"${rec.name}" ya está en tu agenda con el monto de la regla. Revísalo y ajústalo si cambió este mes.`
        : `Hoy toca "${rec.name}". Confírmalo para registrarlo este mes.`,
      metadata: { recurringId: String(rec._id), key },
    });
  }

  /** Recurrentes manuales o de plantilla que aún no se registran este mes. */
  async getPendingForCurrentMonth(
    userId: string,
  ): Promise<RecurringDocument[]> {
    const today = bogotaToday();
    const key = monthKey(today.year, today.month);
    // Inicio del mes en Bogotá (UTC-5) para reglas anteriores a la clave de mes.
    const monthStart = new Date(Date.UTC(today.year, today.month - 1, 1, 5));

    return this.recurringModel
      .find({
        userId: new Types.ObjectId(userId),
        isActive: true,
        mode: { $in: [RecurringMode.MANUAL, RecurringMode.TEMPLATE] },
        lastGeneratedKey: { $ne: key },
        // Reglas anteriores a la clave de mes: se mira la fecha de la última generación.
        $or: [
          { lastGeneratedAt: null },
          { lastGeneratedAt: { $lt: monthStart } },
        ],
      })
      .populate('categoryId', CATEGORY_FIELDS)
      .exec();
  }
}
