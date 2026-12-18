import {
  createParamDecorator,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  DEFAULT_THEME_PREFERENCE,
  type ThemePreference,
  type UserDocument,
} from '../../users/user.schema';
import { hasAcceptedCurrentTerms } from '../../legal/legal-versions';

/** Datos del usuario autenticado que usan los controladores. */
export interface AuthUser {
  id: string;
  name: string;
  email: string;
  currency: string;
  themePreference: ThemePreference;
  /** true si falta aceptar la versión vigente de términos y privacidad (§5.2). */
  mustAcceptTerms: boolean;
}

/** Request de Express después de pasar por JwtStrategy.validate(). */
export type AuthenticatedRequest = Request & { user?: UserDocument };

export function toAuthUser(user: UserDocument): AuthUser {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    currency: user.currency,
    themePreference: user.themePreference ?? DEFAULT_THEME_PREFERENCE,
    mustAcceptTerms: !hasAcceptedCurrentTerms(user),
  };
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUser => {
    const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    // Solo se usa detrás de JwtAuthGuard; si falta el usuario es un error de configuración.
    if (!request.user) throw new UnauthorizedException();
    return toAuthUser(request.user);
  },
);
