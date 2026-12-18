import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { UsersService } from './users.service';
import { User } from './user.schema';

/** Imita la cadena query.select().exec() de Mongoose. */
interface QueryMock<T> {
  select: jest.Mock<QueryMock<T>, []>;
  exec: jest.Mock<Promise<T>, []>;
}

function query<T>(result: T): QueryMock<T> {
  const chain: QueryMock<T> = {
    select: jest.fn<QueryMock<T>, []>(() => chain),
    exec: jest.fn<Promise<T>, []>(() => Promise.resolve(result)),
  };
  return chain;
}

/** Cobro por defecto de una cuenta sin configurar: mensual, día 1, sin sueldo. */
const PAY = { payFrequency: 'monthly', payDays: [1], defaultSalaries: [] };

describe('UsersService · preferencias', () => {
  const userId = new Types.ObjectId().toString();
  let service: UsersService;
  let model: { findOne: jest.Mock; findOneAndUpdate: jest.Mock };

  beforeEach(async () => {
    model = { findOne: jest.fn(), findOneAndUpdate: jest.fn() };
    const moduleRef = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: getModelToken(User.name), useValue: model },
      ],
    }).compile();
    service = moduleRef.get(UsersService);
  });

  describe('getPreferences', () => {
    it('devuelve la preferencia guardada', async () => {
      model.findOne.mockReturnValue(query({ themePreference: 'dark' }));

      await expect(service.getPreferences(userId)).resolves.toEqual({
        themePreference: 'dark',
        ...PAY,
      });
      expect(model.findOne).toHaveBeenCalledWith({
        _id: userId,
        isActive: true,
      });
    });

    it('usa "system" para usuarios creados antes del rediseño (sin el campo)', async () => {
      model.findOne.mockReturnValue(query({}));

      await expect(service.getPreferences(userId)).resolves.toEqual({
        themePreference: 'system',
        ...PAY,
      });
    });

    it('responde 404 si el usuario no existe o está desactivado', async () => {
      model.findOne.mockReturnValue(query(null));

      await expect(service.getPreferences(userId)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('updatePreferences', () => {
    it('guarda solo el tema, sobre el usuario activo del token, con validadores', async () => {
      model.findOneAndUpdate.mockReturnValue(
        query({ themePreference: 'light' }),
      );

      await expect(
        service.updatePreferences(userId, { themePreference: 'light' }),
      ).resolves.toEqual({ themePreference: 'light', ...PAY });
      expect(model.findOneAndUpdate).toHaveBeenCalledWith(
        { _id: userId, isActive: true },
        { $set: { themePreference: 'light' } },
        { returnDocument: 'after', runValidators: true },
      );
    });

    it('ignora campos que no son preferencias aunque lleguen en el objeto', async () => {
      model.findOneAndUpdate.mockReturnValue(
        query({ themePreference: 'dark' }),
      );
      const changes = {
        themePreference: 'dark',
        email: 'otro@correo.com',
        isActive: false,
      } as unknown as Parameters<UsersService['updatePreferences']>[1];

      await service.updatePreferences(userId, changes);

      const [, update] = model.findOneAndUpdate.mock.calls[0] as [
        unknown,
        { $set: Record<string, unknown> },
      ];
      expect(update.$set).toEqual({ themePreference: 'dark' });
    });

    it('responde 404 si el usuario no existe o está desactivado', async () => {
      model.findOneAndUpdate.mockReturnValue(query(null));

      await expect(
        service.updatePreferences(userId, { themePreference: 'dark' }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('configuración de cobro', () => {
    const current = (over: Record<string, unknown> = {}) =>
      model.findOne.mockReturnValue(query(over));
    const saved = (over: Record<string, unknown>) =>
      model.findOneAndUpdate.mockReturnValue(query(over));
    const setOf = () =>
      (
        model.findOneAndUpdate.mock.calls[0] as [
          unknown,
          { $set: Record<string, unknown> },
        ]
      )[1].$set;

    it('datos corruptos en la base se leen como mensual con cobro el día 1', async () => {
      model.findOne.mockReturnValue(
        query({
          payFrequency: 'biweekly',
          payDays: [30, 15],
          defaultSalaries: ['x'],
        }),
      );
      await expect(service.getPayConfig(userId)).resolves.toEqual({
        frequency: 'monthly',
        payDays: [1],
      });
    });

    it('guarda quincenal con dos días ordenados', async () => {
      current();
      saved({ payFrequency: 'biweekly', payDays: [15, 30] });
      await service.updatePreferences(userId, {
        payFrequency: 'biweekly',
        payDays: [15, 30],
      });
      expect(setOf()).toEqual({ payFrequency: 'biweekly', payDays: [15, 30] });
    });

    it.each([
      ['solo la frecuencia', { payFrequency: 'biweekly' }],
      ['solo los días', { payDays: [15, 30] }],
      ['quincenal con un día', { payFrequency: 'biweekly', payDays: [15] }],
      [
        'quincenal desordenado',
        { payFrequency: 'biweekly', payDays: [30, 15] },
      ],
      ['mensual con dos días', { payFrequency: 'monthly', payDays: [1, 15] }],
    ])('rechaza %s sin escribir en la base', async (_n, changes) => {
      current();
      await expect(
        service.updatePreferences(
          userId,
          changes as Parameters<UsersService['updatePreferences']>[1],
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(model.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('exige un sueldo por periodo (o ninguno) según la configuración', async () => {
      current({ payFrequency: 'biweekly', payDays: [15, 30] });
      await expect(
        service.updatePreferences(userId, { defaultSalaries: [100] }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(model.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('al pasar a mensual descarta el sueldo del segundo periodo', async () => {
      current({
        payFrequency: 'biweekly',
        payDays: [15, 30],
        defaultSalaries: [100, 200],
      });
      saved({ payFrequency: 'monthly', payDays: [5], defaultSalaries: [100] });
      await service.updatePreferences(userId, {
        payFrequency: 'monthly',
        payDays: [5],
      });
      expect(setOf()).toEqual({
        payFrequency: 'monthly',
        payDays: [5],
        defaultSalaries: [100],
      });
    });
  });
});
