import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { UsersService, BCRYPT_ROUNDS } from '../users/users.service';
import { CategoriesService } from '../categories/categories.service';
import { UserDocument } from '../users/user.schema';
import {
  AuthUser,
  toAuthUser,
} from '../common/decorators/current-user.decorator';
import { NotificationsService } from '../notifications/notifications.service';
import { DeviceCredential, DevicesService } from './devices/devices.service';
import type { DevicePlatform } from './dto/device.dto';

export interface AuthResponse {
  user: AuthUser;
  access_token: string;
}

const INVALID_CREDENTIALS = 'Credenciales inválidas';

/** Hash de relleno para gastar el mismo tiempo cuando el correo no existe (B9). */
let dummyHash: string | undefined;
function getDummyHash(): string {
  dummyHash ??= bcrypt.hashSync('contraseña-de-relleno', BCRYPT_ROUNDS);
  return dummyHash;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private usersService: UsersService,
    private jwtService: JwtService,
    private categoriesService: CategoriesService,
    private devices: DevicesService,
    private notifications: NotificationsService,
  ) {}

  async register(
    name: string,
    email: string,
    password: string,
    terms?: { ip?: string },
  ): Promise<AuthResponse> {
    const user = await this.usersService.create(name, email, password, terms);
    return this.startSession(user);
  }

  async login(email: string, password: string): Promise<AuthResponse> {
    const user = await this.usersService.findByEmail(email);
    // Siempre se ejecuta bcrypt: si no, "correo inexistente" respondería más rápido que
    // "contraseña incorrecta" y delataría qué correos existen.
    const valid = await bcrypt.compare(
      password,
      user?.password ?? getDummyHash(),
    );
    if (!user || !valid) throw new UnauthorizedException(INVALID_CREDENTIALS);

    return this.startSession(user);
  }

  async acceptTerms(userId: string, ip?: string): Promise<AuthUser> {
    return toAuthUser(await this.usersService.acceptTerms(userId, ip));
  }

  /** Activa el acceso con huella en este dispositivo (requiere sesión iniciada). */
  async registerDevice(
    userId: string,
    email: string,
    info: { password: string; name?: string; platform: DevicePlatform },
  ): Promise<DeviceCredential> {
    // Reautenticación: con solo un JWT robado no se puede dejar un acceso permanente.
    const user = await this.usersService.findByEmail(email);
    const valid =
      !!user &&
      String(user._id) === userId &&
      (await bcrypt.compare(info.password, user.password));
    if (!valid) throw new UnauthorizedException(INVALID_CREDENTIALS);
    const credential = await this.devices.register(userId, {
      name: info.name,
      platform: info.platform,
    });
    // Aviso de seguridad: un fallo al crearlo no debe impedir activar el acceso.
    await this.notifications
      .notifyNewDevice(userId, info.name?.trim() ?? '')
      .catch(() =>
        this.logger.warn('No se pudo crear el aviso de nuevo dispositivo.'),
      );
    return credential;
  }

  revokeDevice(userId: string, deviceId: string): Promise<void> {
    return this.devices.revoke(userId, deviceId);
  }

  /** Entra con el token del dispositivo (el teléfono lo lee tras pasar la huella). */
  async deviceLogin(
    deviceId: string,
    deviceToken: string,
  ): Promise<AuthResponse> {
    const userId = await this.devices.redeem(deviceId, deviceToken);
    if (!userId) throw new UnauthorizedException(INVALID_CREDENTIALS);

    const user = await this.usersService.findActiveById(userId);
    if (!user) throw new UnauthorizedException(INVALID_CREDENTIALS);

    return this.startSession(user);
  }

  private async startSession(user: UserDocument): Promise<AuthResponse> {
    const authUser = toAuthUser(user);
    await this.categoriesService.seedDefaults(authUser.id);
    // `tv` permite invalidar todos los tokens de un usuario (cambio de contraseña).
    // Ya no se firma el correo: no hacía falta y es un dato personal dentro del token.
    const payload = { sub: authUser.id, tv: user.tokenVersion ?? 0 };
    return { user: authUser, access_token: this.jwtService.sign(payload) };
  }
}
