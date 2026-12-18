import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type {
  CategoryTotalRow,
  MonthTotalRow,
  TotalRow,
} from '../common/types/aggregate-rows';
import { Model, Types } from 'mongoose';
import { CategoriesService } from '../categories/categories.service';
import { Expense, ExpenseDocument } from './expense.schema';
import { CreateExpenseDto } from './dto/create-expense.dto';

@Injectable()
export class ExpensesService {
  constructor(
    @InjectModel(Expense.name) private expenseModel: Model<ExpenseDocument>,
    private categories: CategoriesService,
  ) {}

  async create(
    userId: string,
    dto: CreateExpenseDto,
  ): Promise<ExpenseDocument> {
    await this.categories.assertUsable(userId, dto.categoryId, 'expense');
    const expense = new this.expenseModel({
      ...dto,
      userId: new Types.ObjectId(userId),
      categoryId: new Types.ObjectId(dto.categoryId),
      // recurringId solo lo asigna el servicio de recurrentes; el cliente no lo envía.
      recurringId: null,
      date: new Date(dto.date),
    });
    return expense.save();
  }

  async findByMonth(
    userId: string,
    year: number,
    month: number,
  ): Promise<ExpenseDocument[]> {
    const start = new Date(Date.UTC(year, month - 1, 1));
    const end = new Date(Date.UTC(year, month, 1));
    return this.expenseModel
      .find({
        userId: new Types.ObjectId(userId),
        date: { $gte: start, $lt: end },
      })
      .populate('categoryId', 'name icon color')
      .sort({ date: -1, createdAt: -1 })
      .exec();
  }

  async findAll(userId: string): Promise<ExpenseDocument[]> {
    return this.expenseModel
      .find({ userId: new Types.ObjectId(userId) })
      .populate('categoryId', 'name icon color')
      .sort({ date: -1, createdAt: -1 })
      .exec();
  }

  async findOne(userId: string, id: string): Promise<ExpenseDocument> {
    const expense = await this.expenseModel
      .findOne({
        _id: new Types.ObjectId(id),
        userId: new Types.ObjectId(userId),
      })
      .populate('categoryId', 'name icon color')
      .exec();
    if (!expense) throw new NotFoundException('Gasto no encontrado');
    return expense;
  }

  async update(
    userId: string,
    id: string,
    dto: Partial<CreateExpenseDto>,
  ): Promise<ExpenseDocument> {
    const update: Record<string, unknown> = { ...dto };
    if (dto.categoryId) {
      const current = await this.expenseModel
        .findOne({
          _id: new Types.ObjectId(id),
          userId: new Types.ObjectId(userId),
        })
        .select('categoryId')
        .lean()
        .exec();
      if (!current) throw new NotFoundException('Gasto no encontrado');
      // Solo se valida si cambia: el movimiento conserva su categoría aunque ya esté inactiva.
      if (String(current.categoryId) !== dto.categoryId) {
        await this.categories.assertUsable(userId, dto.categoryId, 'expense');
      }
      update.categoryId = new Types.ObjectId(dto.categoryId);
    }
    if (dto.date) update.date = new Date(dto.date);

    const expense = await this.expenseModel
      .findOneAndUpdate(
        { _id: new Types.ObjectId(id), userId: new Types.ObjectId(userId) },
        update,
        { returnDocument: 'after' },
      )
      .populate('categoryId', 'name icon color')
      .exec();
    if (!expense) throw new NotFoundException('Gasto no encontrado');
    return expense;
  }

  async remove(userId: string, id: string): Promise<void> {
    const result = await this.expenseModel
      .deleteOne({
        _id: new Types.ObjectId(id),
        userId: new Types.ObjectId(userId),
      })
      .exec();
    if (result.deletedCount === 0)
      throw new NotFoundException('Gasto no encontrado');
  }

  async getTotalByMonth(
    userId: string,
    year: number,
    month: number,
  ): Promise<number> {
    const start = new Date(Date.UTC(year, month - 1, 1));
    const end = new Date(Date.UTC(year, month, 1));
    const result = await this.expenseModel.aggregate<TotalRow>([
      {
        $match: {
          userId: new Types.ObjectId(userId),
          date: { $gte: start, $lt: end },
        },
      },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]);
    return result[0]?.total ?? 0;
  }

  async getMonthlyTotals(
    userId: string,
    year: number,
  ): Promise<{ month: number; total: number }[]> {
    const start = new Date(Date.UTC(year, 0, 1));
    const end = new Date(Date.UTC(year + 1, 0, 1));
    const result = await this.expenseModel.aggregate<MonthTotalRow>([
      {
        $match: {
          userId: new Types.ObjectId(userId),
          date: { $gte: start, $lt: end },
        },
      },
      {
        $group: {
          _id: { month: { $month: '$date' } },
          total: { $sum: '$amount' },
        },
      },
      { $sort: { '_id.month': 1 } },
    ]);
    return result.map((r) => ({ month: r._id.month, total: r.total }));
  }

  async getByCategoryForMonth(userId: string, year: number, month: number) {
    const start = new Date(Date.UTC(year, month - 1, 1));
    const end = new Date(Date.UTC(year, month, 1));
    return this.expenseModel.aggregate<CategoryTotalRow>([
      {
        $match: {
          userId: new Types.ObjectId(userId),
          date: { $gte: start, $lt: end },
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
      { $sort: { total: -1 } },
    ]);
  }
}
