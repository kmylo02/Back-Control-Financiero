import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { UsersService } from '../../users/users.service';
import type { UserDocument } from '../../users/user.schema';

export interface JwtPayload {
  sub: string;
  /** Versión de sesiones del usuario al emitir el token. Los tokens viejos no lo traen (= 0). */
  tv?: number;
  /** Solo en tokens emitidos antes del rediseño; ya no se firma ni se usa. */
  email?: string;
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
   * Un token válido de un usuario que ya no existe, fue desactivado o cuyas sesiones se
   * invalidaron (cambio de contraseña) responde 401.
   */
  async validate(payload: JwtPayload): Promise<UserDocument> {
    if (typeof payload.sub !== 'string' || !OBJECT_ID.test(payload.sub)) {
      throw new UnauthorizedException();
    }
    const user = await this.usersService.findActiveById(payload.sub);
    if (!user) throw new UnauthorizedException();
    if ((payload.tv ?? 0) !== (user.tokenVersion ?? 0)) {
      throw new UnauthorizedException();
    }
    return user;
  }
}
