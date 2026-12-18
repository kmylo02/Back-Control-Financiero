import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type {
  CategoryTotalRow,
  MonthTotalRow,
  TotalRow,
} from '../common/types/aggregate-rows';
import { Model, Types } from 'mongoose';
import { CategoriesService } from '../categories/categories.service';
import { RecurringService } from '../recurring/recurring.service';
import { UsersService } from '../users/users.service';
import { isValidOverride } from '../common/utils/periods';
import { BillItem, BillItemDocument, BillStatus } from './bill-item.schema';
import { CreateBillItemDto } from './dto/create-bill-item.dto';

/** Días que tiene un mes (el día 31 no existe en abril). */
function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function assertDayExists(
  dto: Pick<CreateBillItemDto, 'dueDay' | 'year' | 'month'>,
) {
  if (dto.dueDay > daysInMonth(dto.year, dto.month)) {
    throw new BadRequestException(
      `Ese mes no tiene día ${dto.dueDay}. Elige una fecha del mes.`,
    );
  }
}

@Injectable()
export class BillItemsService {
  constructor(
    @InjectModel(BillItem.name) private billModel: Model<BillItemDocument>,
    private readonly categories: CategoriesService,
    private readonly recurring: RecurringService,
    private readonly users: UsersService,
  ) {}

  /** El segundo sueldo solo existe si el usuario cobra quincenal. */
  private async assertOverrideApplies(
    userId: string,
    periodOverride: 1 | 2,
  ): Promise<void> {
    const config = await this.users.getPayConfig(userId);
    if (!isValidOverride(periodOverride, config)) {
      throw new BadRequestException(
        'Tu configuración de cobro es mensual: solo hay un sueldo.',
      );
    }
  }

  /** "Repetir cada mes": además de marcar el pago, deja creada la regla recurrente. */
  private async ensureRule(
    userId: string,
    bill: BillItemDocument,
  ): Promise<void> {
    if (!bill.isRecurring) return;
    const categoryId = bill.categoryId
      ? String(
          (bill.categoryId as { _id?: Types.ObjectId })._id ?? bill.categoryId,
        )
      : null;
    const ruleId = await this.recurring.ensureFromBill(userId, {
      name: bill.name,
      amount: bill.amount,
      categoryId,
      day: bill.preferredDay ?? bill.dueDay,
      year: bill.year,
      month: bill.month,
    });
    if (ruleId && !bill.recurringId) {
      // Si la regla ya generó este mes, el índice único impide duplicar el vínculo.
      await this.billModel
        .updateOne(
          { _id: bill._id, userId: bill.userId },
          { recurringId: ruleId },
        )
        .exec()
        .catch(() => undefined);
    }
  }

  async findByMonth(
    userId: string,
    year: number,
    month: number,
  ): Promise<BillItemDocument[]> {
    return this.billModel
      .find({ userId: new Types.ObjectId(userId), year, month })
      .populate('categoryId', 'name color icon')
      .sort({ dueDay: 1, createdAt: 1 })
      .exec();
  }

  async create(
    userId: string,
    dto: CreateBillItemDto,
  ): Promise<BillItemDocument> {
    assertDayExists(dto);
    if (dto.categoryId) {
      await this.categories.assertUsable(userId, dto.categoryId, 'expense');
    }
    const { paid, periodOverride, ...rest } = dto;
    if (periodOverride)
      await this.assertOverrideApplies(userId, periodOverride);
    const bill = new this.billModel({
      ...rest,
      ...(periodOverride ? { periodOverride } : {}),
      userId: new Types.ObjectId(userId),
      categoryId: dto.categoryId
        ? new Types.ObjectId(dto.categoryId)
        : undefined,
      status: paid ? BillStatus.PAID : BillStatus.PENDING,
      paidAt: paid ? new Date() : undefined,
    });
    const saved = await bill.save();
    await this.ensureRule(userId, saved);
    return saved.populate('categoryId', 'name color icon');
  }

  async update(
    userId: string,
    id: string,
    dto: CreateBillItemDto,
  ): Promise<BillItemDocument> {
    assertDayExists(dto);
    const filter = {
      _id: new Types.ObjectId(id),
      userId: new Types.ObjectId(userId),
    };
    const current = await this.billModel
      .findOne(filter)
      .select('categoryId status periodOverride')
      .lean()
      .exec();
    if (!current) throw new NotFoundException('Pago no encontrado');

    const { paid, categoryId, periodOverride, ...rest } = dto;
    const update: Record<string, unknown> = { ...rest };
    const unset: Record<string, 1> = {};
    if (periodOverride === null) {
      // Vuelve al periodo automático (omitir el campo conservaría el manual).
      unset.periodOverride = 1;
    } else if (periodOverride) {
      // Solo se valida si cambia: un pago fijado al sueldo 2 se puede seguir editando aunque el
      // usuario haya pasado a mensual (el periodo manual se ignora al calcular, pero no se pierde).
      if (current.periodOverride !== periodOverride) {
        await this.assertOverrideApplies(userId, periodOverride);
      }
      update.periodOverride = periodOverride;
    }
    if (categoryId === null) {
      // "Sin categoría": se quita la anterior (omitir el campo la conservaría).
      unset.categoryId = 1;
    } else if (categoryId) {
      // Solo se valida si cambia: el pago conserva su categoría aunque ya esté inactiva.
      if (String(current.categoryId ?? '') !== categoryId) {
        await this.categories.assertUsable(userId, categoryId, 'expense');
      }
      update.categoryId = new Types.ObjectId(categoryId);
    }
    if (paid !== undefined && paid !== (current.status === BillStatus.PAID)) {
      update.status = paid ? BillStatus.PAID : BillStatus.PENDING;
      update.paidAt = paid ? new Date() : null;
    }
    const bill = await this.billModel
      .findOneAndUpdate(
        filter,
        Object.keys(unset).length > 0
          ? { $set: update, $unset: unset }
          : update,
        { returnDocument: 'after' },
      )
      .populate('categoryId', 'name color icon')
      .exec();
    if (!bill) throw new NotFoundException('Pago no encontrado');
    await this.ensureRule(userId, bill);
    return bill;
  }

  /** Marca como pagado o deshace. Idempotente: repetir la misma acción no cambia nada. */
  async setPaid(
    userId: string,
    id: string,
    paid: boolean,
  ): Promise<BillItemDocument> {
    const filter = {
      _id: new Types.ObjectId(id),
      userId: new Types.ObjectId(userId),
    };
    const current = await this.billModel
      .findOne(filter)
      .select('status')
      .lean()
      .exec();
    if (!current) throw new NotFoundException('Pago no encontrado');
    if ((current.status === BillStatus.PAID) !== paid) {
      await this.billModel
        .updateOne(filter, {
          status: paid ? BillStatus.PAID : BillStatus.PENDING,
          paidAt: paid ? new Date() : null,
        })
        .exec();
    }
    const bill = await this.billModel
      .findOne(filter)
      .populate('categoryId', 'name color icon')
      .exec();
    if (!bill) throw new NotFoundException('Pago no encontrado');
    return bill;
  }

  /** Compatibilidad con clientes anteriores. Los nuevos usan `setPaid`. */
  async toggleStatus(userId: string, id: string): Promise<BillItemDocument> {
    const bill = await this.billModel
      .findOne({
        _id: new Types.ObjectId(id),
        userId: new Types.ObjectId(userId),
      })
      .exec();
    if (!bill) throw new NotFoundException('Pago no encontrado');
    return this.setPaid(userId, id, bill.status !== BillStatus.PAID);
  }

  async remove(userId: string, id: string): Promise<void> {
    const result = await this.billModel
      .deleteOne({
        _id: new Types.ObjectId(id),
        userId: new Types.ObjectId(userId),
      })
      .exec();
    if (result.deletedCount === 0)
      throw new NotFoundException('Pago no encontrado');
  }

  async getTotalPaidByMonth(
    userId: string,
    year: number,
    month: number,
  ): Promise<number> {
    const result = await this.billModel.aggregate<TotalRow>([
      {
        $match: {
          userId: new Types.ObjectId(userId),
          year,
          month,
          status: BillStatus.PAID,
        },
      },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]);
    return result[0]?.total ?? 0;
  }

  /** Pagado por mes de un año (los pagos de agenda cuentan como gasto al marcarse pagados). */
  async getMonthlyPaidTotals(
    userId: string,
    year: number,
  ): Promise<{ month: number; total: number }[]> {
    const rows = await this.billModel.aggregate<MonthTotalRow>([
      {
        $match: {
          userId: new Types.ObjectId(userId),
          year,
          status: BillStatus.PAID,
        },
      },
      {
        $group: { _id: { month: '$month' }, total: { $sum: '$amount' } },
      },
      { $sort: { '_id.month': 1 } },
    ]);
    return rows.map((r) => ({ month: r._id.month, total: r.total }));
  }

  /** Lo que falta por pagar en la agenda del mes, en total y por categoría. */
  async getPendingByMonth(
    userId: string,
    year: number,
    month: number,
  ): Promise<{
    total: number;
    byCategory: { categoryId: string; total: number }[];
  }> {
    const rows = await this.billModel.aggregate<{
      _id: Types.ObjectId | null;
      total: number;
    }>([
      {
        $match: {
          userId: new Types.ObjectId(userId),
          year,
          month,
          status: BillStatus.PENDING,
        },
      },
      { $group: { _id: '$categoryId', total: { $sum: '$amount' } } },
    ]);
    return {
      total: rows.reduce((acc, r) => acc + r.total, 0),
      byCategory: rows
        .filter((r) => r._id)
        .map((r) => ({ categoryId: String(r._id), total: r.total })),
    };
  }

  /** Pagado por categoría en el mes, con la categoría (los pagos sin categoría solo suman al total). */
  async getPaidByCategory(
    userId: string,
    year: number,
    month: number,
  ): Promise<CategoryTotalRow[]> {
    return this.billModel.aggregate<CategoryTotalRow>([
      {
        $match: {
          userId: new Types.ObjectId(userId),
          year,
          month,
          status: BillStatus.PAID,
          categoryId: { $exists: true, $ne: null },
        },
      },
      {
        $group: {
          _id: '$categoryId',
          total: { $sum: '$amount' },
          count: { $sum: 1 },
        },
      },
      {
        // Une solo categorías del mismo usuario y expone lo mínimo para el reporte.
        $lookup: {
          from: 'categories',
          let: { cid: '$_id' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ['$_id', '$$cid'] },
                    { $eq: ['$userId', new Types.ObjectId(userId)] },
                  ],
                },
              },
            },
            { $project: { name: 1, icon: 1, color: 1, type: 1 } },
          ],
          as: 'category',
        },
      },
      { $unwind: '$category' },
    ]);
  }

  /**
   * "Traer recurrentes": copia a `year/month` los pagos marcados como recurrentes del mes
   * anterior que todavía no estén (mismo nombre y día). Quedan pendientes. No duplica si se repite.
   */
  async bringRecurring(
    userId: string,
    year: number,
    month: number,
  ): Promise<number> {
    const uid = new Types.ObjectId(userId);
    const prevMonth = month === 1 ? 12 : month - 1;
    const prevYear = month === 1 ? year - 1 : year;

    const paused = await this.recurring.pausedIds(userId);
    const [source, current] = await Promise.all([
      this.billModel
        .find({
          userId: uid,
          year: prevYear,
          month: prevMonth,
          isRecurring: true,
          // Una regla pausada no se vuelve a copiar a la agenda.
          recurringId: { $nin: paused },
        })
        .lean()
        .exec(),
      this.billModel.find({ userId: uid, year, month }).lean().exec(),
    ]);
    const key = (name: string, day: number) =>
      `${name.trim().toLowerCase()}|${day}`;
    const taken = new Set(current.map((b) => key(b.name, b.dueDay)));
    // Una regla que ya tiene su pago este mes (aunque el usuario movió el día) no se vuelve a traer.
    const takenRules = new Set(
      current.filter((b) => b.recurringId).map((b) => String(b.recurringId)),
    );
    const max = daysInMonth(year, month);

    const pending = source
      .map((b) => {
        const preferredDay = b.preferredDay ?? b.dueDay;
        return { b, preferredDay, dueDay: Math.min(preferredDay, max) };
      })
      // Pagos que ya están (por ejemplo creados a mano) no se vuelven a traer.
      .filter(
        ({ b, dueDay }) =>
          !taken.has(key(b.name, dueDay)) &&
          !(b.recurringId && takenRules.has(String(b.recurringId))),
      );

    // Upsert por pago de origen + mes: si dos peticiones llegan a la vez, la segunda no duplica.
    const ops = pending.map(({ b, preferredDay, dueDay }) => ({
      updateOne: {
        filter: { userId: uid, recurringSourceId: b._id, year, month },
        update: {
          $setOnInsert: {
            name: b.name,
            amount: b.amount,
            categoryId: b.categoryId,
            dueDay,
            preferredDay,
            status: BillStatus.PENDING,
            isRecurring: true,
            notes: b.notes,
            ...(b.periodOverride ? { periodOverride: b.periodOverride } : {}),
            // Conserva el vínculo con la regla: la tarea diaria reconoce la copia y no la duplica.
            ...(b.recurringId ? { recurringId: b.recurringId } : {}),
          },
        },
        upsert: true,
      },
    }));
    if (ops.length === 0) return 0;
    try {
      const result = await this.billModel.bulkWrite(ops, { ordered: false });
      return result.upsertedCount;
    } catch (e) {
      // Una petición simultánea ya creó el pago (índice único): no es un error para quien llama.
      if ((e as { code?: number }).code === 11000) {
        return (
          (e as { result?: { upsertedCount?: number } }).result
            ?.upsertedCount ?? 0
        );
      }
      throw e;
    }
  }

  async copyToNextMonth(
    userId: string,
    year: number,
    month: number,
  ): Promise<number> {
    if (year === 2100 && month === 12) {
      throw new BadRequestException('No hay un mes siguiente al que copiar.');
    }
    const next =
      month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
    return this.bringRecurring(userId, next.year, next.month);
  }
}
