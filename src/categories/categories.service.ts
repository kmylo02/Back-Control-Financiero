import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Category, CategoryDocument, CategoryType } from './category.schema';
import { CreateCategoryDto } from './dto/create-category.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';
import { Expense, ExpenseDocument } from '../expenses/expense.schema';
import { Income, IncomeDocument } from '../incomes/income.schema';
import { Recurring, RecurringDocument } from '../recurring/recurring.schema';
import { BillItem, BillItemDocument } from '../bill-items/bill-item.schema';

/** Categoría tal como la ve el cliente: con el conteo de movimientos que la usan. */
export type CategoryView = Record<string, unknown> & {
  _id: Types.ObjectId;
  usageCount: number;
};

/** Nombres únicos sin distinguir mayúsculas (incluye las inactivas). */
/** Tope por usuario: evita llenar la colección con categorías. */
const MAX_CATEGORIES_PER_USER = 200;

/** Nombres únicos sin distinguir mayúsculas ni tildes (incluye las inactivas). */
const NAME_COLLATION = { locale: 'es', strength: 1 } as const;

const DEFAULT_CATEGORIES = [
  {
    name: 'Arriendo/Hipoteca',
    type: CategoryType.EXPENSE,
    icon: 'home',
    color: '#ef4444',
    isDefault: true,
  },
  {
    name: 'Servicios públicos',
    type: CategoryType.EXPENSE,
    icon: 'flash',
    color: '#f97316',
    isDefault: true,
  },
  {
    name: 'Alimentación',
    type: CategoryType.EXPENSE,
    icon: 'restaurant',
    color: '#eab308',
    isDefault: true,
  },
  {
    name: 'Transporte',
    type: CategoryType.EXPENSE,
    icon: 'car',
    color: '#22c55e',
    isDefault: true,
  },
  {
    name: 'Salud',
    type: CategoryType.EXPENSE,
    icon: 'medkit',
    color: '#06b6d4',
    isDefault: true,
  },
  {
    name: 'Entretenimiento',
    type: CategoryType.EXPENSE,
    icon: 'film',
    color: '#8b5cf6',
    isDefault: true,
  },
  {
    name: 'Ropa',
    type: CategoryType.EXPENSE,
    icon: 'shirt',
    color: '#ec4899',
    isDefault: true,
  },
  {
    name: 'Educación',
    type: CategoryType.EXPENSE,
    icon: 'school',
    color: '#14b8a6',
    isDefault: true,
  },
  {
    name: 'Gastos hormiga',
    type: CategoryType.EXPENSE,
    icon: 'cafe',
    color: '#a16207',
    isDefault: true,
  },
  {
    name: 'Suscripciones',
    type: CategoryType.EXPENSE,
    icon: 'card',
    color: '#6366f1',
    isDefault: true,
  },
  {
    name: 'Salario',
    type: CategoryType.INCOME,
    icon: 'cash',
    color: '#16a34a',
    isDefault: true,
  },
  {
    name: 'Freelance',
    type: CategoryType.INCOME,
    icon: 'laptop',
    color: '#0ea5e9',
    isDefault: true,
  },
  {
    name: 'Otros ingresos',
    type: CategoryType.INCOME,
    icon: 'trending-up',
    color: '#7c3aed',
    isDefault: true,
  },
];

@Injectable()
export class CategoriesService {
  /** Siembras en curso por usuario, para no sembrar dos veces en paralelo. */
  private readonly seedingByUser = new Map<string, Promise<void>>();

  constructor(
    @InjectModel(Category.name) private categoryModel: Model<CategoryDocument>,
    @InjectModel(Expense.name) private expenseModel: Model<ExpenseDocument>,
    @InjectModel(Income.name) private incomeModel: Model<IncomeDocument>,
    @InjectModel(Recurring.name)
    private recurringModel: Model<RecurringDocument>,
    @InjectModel(BillItem.name) private billItemModel: Model<BillItemDocument>,
  ) {}

  /**
   * Crea las categorías base de un usuario que todavía no tiene ninguna.
   *
   * Nunca borra ni vuelve a crear categorías. La versión anterior borraba las base y las
   * insertaba de nuevo cuando el conteo no era exacto: les cambiaba el `_id`, dejaba gastos,
   * ingresos y presupuestos apuntando a categorías inexistentes y, con peticiones
   * simultáneas, duplicaba o vaciaba la lista (falla 9.3 del rediseño).
   *
   * Las categorías base nuevas o faltantes de usuarios existentes se agregan con una migración,
   * no aquí. El candado es por proceso: alcanza con una sola instancia del backend.
   */
  seedDefaults(userId: string): Promise<void> {
    const inFlight = this.seedingByUser.get(userId);
    if (inFlight) return inFlight;

    const task = this.seedIfMissing(userId).finally(() =>
      this.seedingByUser.delete(userId),
    );
    this.seedingByUser.set(userId, task);
    return task;
  }

  private async seedIfMissing(userId: string): Promise<void> {
    const uid = new Types.ObjectId(userId);
    const existing = await this.categoryModel.countDocuments({
      userId: uid,
      isDefault: true,
    });
    if (existing > 0) return;
    const defaults = DEFAULT_CATEGORIES.map((cat) => ({ ...cat, userId: uid }));
    await this.categoryModel.insertMany(defaults);
  }

  async create(
    userId: string,
    dto: CreateCategoryDto,
  ): Promise<CategoryDocument> {
    const uid = new Types.ObjectId(userId);
    const total = await this.categoryModel.countDocuments({ userId: uid });
    if (total >= MAX_CATEGORIES_PER_USER) {
      throw new BadRequestException(
        `Llegaste al límite de ${MAX_CATEGORIES_PER_USER} categorías. Inactiva o reutiliza alguna.`,
      );
    }
    await this.assertNameAvailable(uid, dto.name);
    const category = new this.categoryModel({ ...dto, userId: uid });
    return category.save();
  }

  /**
   * Lista las categorías del usuario con `usageCount`.
   * `active: true` → solo activas (formularios); `false` → solo inactivas; sin valor → todas.
   */
  async findAll(
    userId: string,
    opts: { type?: CategoryType; active?: boolean } = {},
  ): Promise<CategoryView[]> {
    await this.seedDefaults(userId);
    const uid = new Types.ObjectId(userId);
    const filter: Record<string, unknown> = { userId: uid };
    if (opts.type) filter.type = { $in: [opts.type, CategoryType.BOTH] };
    // Los documentos anteriores a la migración no tienen isActive: cuentan como activos.
    if (opts.active === true) filter.isActive = { $ne: false };
    if (opts.active === false) filter.isActive = false;

    const [categories, usage] = await Promise.all([
      this.categoryModel
        .find(filter)
        .sort({ name: 1 })
        .collation(NAME_COLLATION)
        .exec(),
      this.usageCounts(uid),
    ]);
    return categories.map((c) => ({
      ...(c.toObject() as unknown as Record<string, unknown>),
      _id: c._id,
      isActive: c.isActive !== false,
      usageCount: usage.get(String(c._id)) ?? 0,
    }));
  }

  async update(
    userId: string,
    id: string,
    dto: UpdateCategoryDto,
  ): Promise<CategoryDocument> {
    const uid = new Types.ObjectId(userId);
    const category = await this.findOwned(uid, id);

    if (category.isDefault) {
      const renames = dto.name !== undefined && dto.name !== category.name;
      const retypes = dto.type !== undefined && dto.type !== category.type;
      if (renames || retypes) {
        throw new BadRequestException(
          'Las categorías base no se pueden renombrar ni cambiar de tipo.',
        );
      }
    } else if (dto.name !== undefined && dto.name !== category.name) {
      await this.assertNameAvailable(uid, dto.name, category._id);
    }

    if (dto.type !== undefined && dto.type !== category.type) {
      const usage = await this.usageOf(uid, category._id);
      if (usage > 0) {
        throw new ConflictException(
          'No se puede cambiar el tipo: la categoría ya tiene movimientos.',
        );
      }
    }

    category.set(dto);
    return category.save();
  }

  /** Inactivar o reactivar. No toca los movimientos que ya usan la categoría. */
  async setActive(
    userId: string,
    id: string,
    isActive: boolean,
  ): Promise<CategoryDocument> {
    const category = await this.findOwned(new Types.ObjectId(userId), id);
    // Idempotente: repetir la acción no cambia la fecha de inactivación.
    if ((category.isActive !== false) === isActive) return category;
    category.isActive = isActive;
    category.inactivatedAt = isActive ? null : new Date();
    return category.save();
  }

  private async findOwned(
    uid: Types.ObjectId,
    id: string,
  ): Promise<CategoryDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Categoría no encontrada');
    }
    const category = await this.categoryModel
      .findOne({ _id: new Types.ObjectId(id), userId: uid })
      .exec();
    if (!category) throw new NotFoundException('Categoría no encontrada');
    return category;
  }

  /** El nombre no puede repetirse entre las categorías del usuario, activas o inactivas. */
  private async assertNameAvailable(
    uid: Types.ObjectId,
    name: string,
    exceptId?: Types.ObjectId,
  ): Promise<void> {
    const filter: Record<string, unknown> = { userId: uid, name };
    if (exceptId) filter._id = { $ne: exceptId };
    const taken = await this.categoryModel
      .exists(filter)
      .collation(NAME_COLLATION);
    if (taken) {
      throw new ConflictException('Ya tienes una categoría con ese nombre.');
    }
  }

  /**
   * Una categoría solo se puede asignar a un movimiento si es del usuario, está activa y es del
   * tipo que corresponde. Se exige al crear y al cambiar de categoría; un movimiento existente
   * conserva la suya aunque luego se inactive.
   */
  async assertUsable(
    userId: string,
    categoryId: string,
    kind: 'expense' | 'income',
  ): Promise<void> {
    const found = Types.ObjectId.isValid(categoryId)
      ? await this.categoryModel
          .findOne({
            _id: new Types.ObjectId(categoryId),
            userId: new Types.ObjectId(userId),
          })
          .select('type isActive')
          .lean()
          .exec()
      : null;
    if (!found) throw new BadRequestException('La categoría no existe.');
    if (found.isActive === false) {
      throw new BadRequestException(
        'La categoría está inactiva. Reactívala o elige otra.',
      );
    }
    const type: string = found.type;
    if (type !== (CategoryType.BOTH as string) && type !== kind) {
      throw new BadRequestException(
        kind === 'expense'
          ? 'Esa categoría es solo de ingresos. Elige una de gastos.'
          : 'Esa categoría es solo de gastos. Elige una de ingresos.',
      );
    }
  }

  /** Usos de una sola categoría (sin recorrer las demás). */
  private async usageOf(
    uid: Types.ObjectId,
    categoryId: Types.ObjectId,
  ): Promise<number> {
    const filter = { userId: uid, categoryId };
    const models: Pick<Model<object>, 'countDocuments'>[] = [
      this.expenseModel,
      this.incomeModel,
      this.recurringModel,
      this.billItemModel,
    ];
    const counts = await Promise.all(
      models.map((m) => m.countDocuments(filter)),
    );
    return counts.reduce((a, b) => a + b, 0);
  }

  /** Movimientos, recurrentes y partidas de agenda que usan cada categoría del usuario. */
  private async usageCounts(uid: Types.ObjectId): Promise<Map<string, number>> {
    const pipeline = [
      { $match: { userId: uid, categoryId: { $ne: null } } },
      { $group: { _id: '$categoryId', n: { $sum: 1 } } },
    ];
    const models: Pick<Model<object>, 'aggregate'>[] = [
      this.expenseModel,
      this.incomeModel,
      this.recurringModel,
      this.billItemModel,
    ];
    const rows = await Promise.all(
      models.map((m) =>
        m.aggregate<{ _id: Types.ObjectId; n: number }>(pipeline),
      ),
    );
    const total = new Map<string, number>();
    for (const row of rows.flat()) {
      total.set(String(row._id), (total.get(String(row._id)) ?? 0) + row.n);
    }
    return total;
  }
}
