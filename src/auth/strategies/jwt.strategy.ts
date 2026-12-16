import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { UsersService } from '../../users/users.service';
import type { UserDocument } from '../../users/user.schema';

export interface JwtPayload {
  sub: string;
  email: string;
}

const OBJECT_ID = /^[a-f0-9]{24}$/i;

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    private usersService: UsersService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.getOrThrow<string>('JWT_SECRET'),
      algorithms: ['HS256'],
    });
  }

  /**
   * Un token válido de un usuario que ya no existe o fue desactivado responde 401 (antes: 404
   * si no existía, y los desactivados seguían entrando hasta que vencía el token).
   */
  async validate(payload: JwtPayload): Promise<UserDocument> {
    if (typeof payload.sub !== 'string' || !OBJECT_ID.test(payload.sub)) {
      throw new UnauthorizedException();
    }
    const user = await this.usersService.findActiveById(payload.sub);
    if (!user) throw new UnauthorizedException();
    return user;
  }
}
