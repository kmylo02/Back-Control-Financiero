import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { CategoriesService } from './categories.service';
import { Category } from './category.schema';
import { Expense } from '../expenses/expense.schema';
import { Income } from '../incomes/income.schema';
import { Recurring } from '../recurring/recurring.schema';
import { BillItem } from '../bill-items/bill-item.schema';

describe('CategoriesService.seedDefaults', () => {
  const userId = new Types.ObjectId().toString();
  let service: CategoriesService;
  let model: {
    countDocuments: jest.Mock;
    insertMany: jest.Mock;
    deleteMany: jest.Mock;
  };

  beforeEach(async () => {
    model = {
      countDocuments: jest.fn(),
      insertMany: jest.fn().mockResolvedValue([]),
      deleteMany: jest.fn(),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        CategoriesService,
        { provide: getModelToken(Category.name), useValue: model },
        // Solo cuentan usos en findAll: aquí no se ejercen.
        { provide: getModelToken(Expense.name), useValue: {} },
        { provide: getModelToken(Income.name), useValue: {} },
        { provide: getModelToken(Recurring.name), useValue: {} },
        { provide: getModelToken(BillItem.name), useValue: {} },
      ],
    }).compile();
    service = moduleRef.get(CategoriesService);
  });

  it('crea las categorías base cuando el usuario no tiene ninguna', async () => {
    model.countDocuments.mockResolvedValue(0);

    await service.seedDefaults(userId);

    expect(model.insertMany).toHaveBeenCalledTimes(1);
    const [[inserted]] = model.insertMany.mock.calls as [
      [Array<{ isDefault: boolean; userId: Types.ObjectId }>],
    ];
    expect(inserted.length).toBeGreaterThan(0);
    expect(inserted.every((c) => c.isDefault)).toBe(true);
    expect(inserted.every((c) => c.userId.toString() === userId)).toBe(true);
  });

  it('no toca nada si el usuario ya tiene categorías base, aunque falten algunas', async () => {
    model.countDocuments.mockResolvedValue(5);

    await service.seedDefaults(userId);

    expect(model.insertMany).not.toHaveBeenCalled();
    expect(model.deleteMany).not.toHaveBeenCalled();
  });

  it('nunca borra categorías', async () => {
    model.countDocuments.mockResolvedValue(0);
    await service.seedDefaults(userId);
    model.countDocuments.mockResolvedValue(20);
    await service.seedDefaults(userId);

    expect(model.deleteMany).not.toHaveBeenCalled();
  });

  it('dos llamadas simultáneas del mismo usuario siembran una sola vez', async () => {
    model.countDocuments.mockResolvedValue(0);

    await Promise.all([
      service.seedDefaults(userId),
      service.seedDefaults(userId),
      service.seedDefaults(userId),
    ]);

    expect(model.countDocuments).toHaveBeenCalledTimes(1);
    expect(model.insertMany).toHaveBeenCalledTimes(1);
  });

  it('libera el candado si la siembra falla, para poder reintentar', async () => {
    model.countDocuments.mockRejectedValueOnce(new Error('db caída'));
    await expect(service.seedDefaults(userId)).rejects.toThrow('db caída');

    model.countDocuments.mockResolvedValue(0);
    await service.seedDefaults(userId);
    expect(model.insertMany).toHaveBeenCalledTimes(1);
  });
});
