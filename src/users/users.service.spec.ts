import { NotFoundException } from '@nestjs/common';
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
      ).resolves.toEqual({ themePreference: 'light' });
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
});
