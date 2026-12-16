import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtStrategy } from './jwt.strategy';
import type { UsersService } from '../../users/users.service';
import type { UserDocument } from '../../users/user.schema';

describe('JwtStrategy.validate', () => {
  const validId = '65a1b2c3d4e5f6a7b8c9d0e1';
  let findActiveById: jest.Mock<Promise<UserDocument | null>, [string]>;
  let strategy: JwtStrategy;

  beforeEach(() => {
    findActiveById = jest.fn<Promise<UserDocument | null>, [string]>();
    const config = new ConfigService({ JWT_SECRET: 'x'.repeat(32) });
    strategy = new JwtStrategy(config, {
      findActiveById,
    } as unknown as UsersService);
  });

  it('devuelve el usuario activo', async () => {
    const user = { _id: validId, name: 'Ana' } as unknown as UserDocument;
    findActiveById.mockResolvedValue(user);

    await expect(
      strategy.validate({ sub: validId, email: 'a@b.co' }),
    ).resolves.toBe(user);
    expect(findActiveById).toHaveBeenCalledWith(validId);
  });

  it('responde 401 si el usuario no existe o está desactivado', async () => {
    findActiveById.mockResolvedValue(null);

    await expect(
      strategy.validate({ sub: validId, email: 'a@b.co' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it.each(['no-es-un-id', '', '123', 'zzzzzzzzzzzzzzzzzzzzzzzz'])(
    'responde 401 sin consultar la base si sub no es un ObjectId (%s)',
    async (sub) => {
      await expect(
        strategy.validate({ sub, email: 'a@b.co' }),
      ).rejects.toBeInstanceOf(UnauthorizedException);
      expect(findActiveById).not.toHaveBeenCalled();
    },
  );
});
