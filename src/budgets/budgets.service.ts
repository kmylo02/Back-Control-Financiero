import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Budget, BudgetDocument } from './budget.schema';
import { CreateBudgetDto } from './dto/create-budget.dto';
import { CategoriesService } from '../categories/categories.service';

/** Gasto de una categoría en el mes: lo ya pagado y lo que falta por pagar en la agenda. */
export interface CategorySpend {
  categoryId: string;
  total: number;
  pending?: number;
}

@Injectable()
export class BudgetsService {
  constructor(
    @InjectModel(Budget.name) private budgetModel: Model<BudgetDocument>,
    private readonly categories: CategoriesService,
  ) {}

  async upsert(userId: string, dto: CreateBudgetDto): Promise<BudgetDocument> {
    const uid = new Types.ObjectId(userId);
    const filter = { userId: uid, year: dto.year, month: dto.month };

    let categoryLimits: { categoryId: Types.ObjectId; limit: number }[] | null =
      null;
    if (dto.categoryLimits !== undefined) {
      // Se normaliza el id (hex en mayúsculas o minúsculas) para detectar repetidos.
      const ids = dto.categoryLimits.map((c) =>
        new Types.ObjectId(c.categoryId).toString(),
      );
      if (new Set(ids).size !== ids.length) {
        throw new BadRequestException(
          'Hay una categoría repetida en los límites.',
        );
      }
      // Una categoría que ya tenía límite se conserva aunque se haya inactivado después.
      const existing = await this.budgetModel
        .findOne(filter)
        .select('categoryLimits.categoryId')
        .lean()
        .exec();
      const kept = new Set(
        (existing?.categoryLimits ?? []).map((c) => String(c.categoryId)),
      );
      for (const id of ids) {
        if (!kept.has(id)) {
          await this.categories.assertUsable(userId, id, 'expense');
        }
      }
      categoryLimits = dto.categoryLimits.map((cl) => ({
        categoryId: new Types.ObjectId(cl.categoryId),
        limit: cl.limit,
      }));
    }

    const update = categoryLimits
      ? { $set: { totalLimit: dto.totalLimit, categoryLimits } }
      : {
          $set: { totalLimit: dto.totalLimit },
          $setOnInsert: { categoryLimits: [] },
        };
    const run = () =>
      this.budgetModel
        .findOneAndUpdate(filter, update, {
          returnDocument: 'after',
          upsert: true,
        })
        .populate('categoryLimits.categoryId', 'name icon color')
        .exec();
    try {
      return await run();
    } catch (e) {
      // Dos guardados simultáneos del mismo mes: el segundo reintenta sobre el documento ya creado.
      if ((e as { code?: number }).code === 11000) return run();
      throw e;
    }
  }

  async findByMonth(
    userId: string,
    year: number,
    month: number,
  ): Promise<BudgetDocument | null> {
    return this.budgetModel
      .findOne({ userId: new Types.ObjectId(userId), year, month })
      .populate('categoryLimits.categoryId', 'name icon color')
      .exec();
  }

  async findByYear(userId: string, year: number): Promise<BudgetDocument[]> {
    return this.budgetModel
      .find({ userId: new Types.ObjectId(userId), year })
      .sort({ month: 1 })
      .exec();
  }

  /**
   * Uso del presupuesto. `totalSpent` es todo lo gastado (movimientos + pagos de agenda pagados);
   * `totalPending` lo que falta por pagar en la agenda, para proyectar el cierre del mes.
   */
  async getSummary(
    userId: string,
    year: number,
    month: number,
    totalSpent: number,
    byCategorySpent: CategorySpend[],
    totalPending = 0,
  ) {
    const budget = await this.findByMonth(userId, year, month);

    if (!budget) {
      return {
        budget: null,
        totalSpent,
        totalPending,
        projected: totalSpent + totalPending,
        remaining: null,
        usagePercent: null,
        projectedPercent: null,
        categoryBreakdown: [],
      };
    }

    const pct = (n: number, limit: number) =>
      limit > 0 ? Math.round((n / limit) * 100) : n > 0 ? 100 : 0;
    const remaining = budget.totalLimit - totalSpent;
    const projected = totalSpent + totalPending;

    const categoryBreakdown = budget.categoryLimits.map((cl) => {
      // `categoryId` viene poblado (objeto) o, si la categoría ya no existe, como null.
      const populated = cl.categoryId as unknown as {
        _id?: Types.ObjectId;
      } | null;
      const id = String(populated?._id ?? cl.categoryId ?? '');
      const row = byCategorySpent.find((c) => c.categoryId === id);
      const spent = row?.total ?? 0;
      const pending = row?.pending ?? 0;
      return {
        categoryId: cl.categoryId,
        limit: cl.limit,
        spent,
        pending,
        remaining: cl.limit - spent,
        usagePercent: pct(spent, cl.limit),
        projectedPercent: pct(spent + pending, cl.limit),
      };
    });

    return {
      budget,
      totalSpent,
      totalPending,
      projected,
      remaining,
      usagePercent: pct(totalSpent, budget.totalLimit),
      projectedPercent: pct(projected, budget.totalLimit),
      categoryBreakdown,
    };
  }

  async remove(userId: string, year: number, month: number): Promise<void> {
    const result = await this.budgetModel
      .deleteOne({ userId: new Types.ObjectId(userId), year, month })
      .exec();
    if (result.deletedCount === 0)
      throw new NotFoundException('Presupuesto no encontrado');
  }
}
