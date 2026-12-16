import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { appUrl } from '../../config/app-config';
import { MailSender } from '../../mail/mail.port';
import {
  RESET_LINK_MINUTES,
  passwordChangedMail,
  resetPasswordMail,
} from '../../mail/mail.templates';
import { UsersService } from '../../users/users.service';
import { DevicesService } from '../devices/devices.service';
import {
  hashSecretToken,
  isSecretTokenFormat,
  newSecretToken,
} from '../secret-token';
import {
  PasswordResetToken,
  PasswordResetTokenDocument,
} from './password-reset-token.schema';

/** Misma respuesta exista o no el correo: no revela qué cuentas hay (§5.1). */
export const FORGOT_PASSWORD_MESSAGE =
  'Si el correo está registrado, te enviamos un enlace para restablecer la contraseña. Revisa también la carpeta de spam.';

export const INVALID_LINK_MESSAGE =
  'Este enlace ya no sirve. Pide uno nuevo para restablecer tu contraseña.';

@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name);

  constructor(
    @InjectModel(PasswordResetToken.name)
    private readonly tokens: Model<PasswordResetTokenDocument>,
    private readonly users: UsersService,
    private readonly devices: DevicesService,
    private readonly mail: MailSender,
    private readonly config: ConfigService,
  ) {}

  /**
   * Crea el enlace y lo envía. Siempre termina igual para quien llama (sin error ni demora
   * distinta según exista la cuenta): el correo se manda en segundo plano.
   */
  async requestReset(email: string): Promise<void> {
    const user = await this.users.findByEmail(email);
    if (!user) return;

    const userId = user._id;
    const now = new Date();
    // Un solo enlace vivo por usuario: los anteriores quedan invalidados.
    await this.tokens.updateMany(
      { userId, usedAt: null },
      { $set: { usedAt: now } },
    );
    const { token, hash } = newSecretToken();
    await this.tokens.create({
      userId,
      tokenHash: hash,
      expiresAt: new Date(now.getTime() + RESET_LINK_MINUTES * 60_000),
      usedAt: null,
    });

    const link = `${appUrl(this.config)}/auth/reset-password?token=${token}`;
    this.sendInBackground(resetPasswordMail(user.email, user.name, link));
  }

  /** ¿Sirve todavía este enlace? No consume el token. */
  async isValid(token: string): Promise<boolean> {
    if (!isSecretTokenFormat(token)) return false;
    return !!(await this.tokens.exists({
      tokenHash: hashSecretToken(token),
      usedAt: null,
      expiresAt: { $gt: new Date() },
    }));
  }

  /**
   * Cambia la contraseña con el enlace. El token se consume primero y de forma atómica:
   * dos solicitudes simultáneas con el mismo enlace no pueden ganar las dos.
   */
  async resetPassword(token: string, password: string): Promise<void> {
    if (!isSecretTokenFormat(token)) {
      throw new BadRequestException(INVALID_LINK_MESSAGE);
    }
    const now = new Date();
    const record = await this.tokens
      .findOneAndUpdate(
        {
          tokenHash: hashSecretToken(token),
          usedAt: null,
          expiresAt: { $gt: now },
        },
        { $set: { usedAt: now } },
        { returnDocument: 'after' },
      )
      .exec();
    if (!record) throw new BadRequestException(INVALID_LINK_MESSAGE);

    // Primero los dispositivos de confianza: si esto falla, la contraseña sigue igual y no
    // queda un token de huella vivo tras el cambio.
    await this.devices.revokeAll(String(record.userId));
    // setPassword sube tokenVersion: todas las sesiones abiertas dejan de valer.
    const user = await this.users.setPassword(String(record.userId), password);
    if (!user) throw new BadRequestException(INVALID_LINK_MESSAGE);

    await this.tokens.updateMany(
      { userId: user._id, usedAt: null },
      { $set: { usedAt: now } },
    );

    this.sendInBackground(
      passwordChangedMail(
        user.email,
        user.name,
        `${appUrl(this.config)}/auth/login`,
      ),
    );
  }

  private sendInBackground(message: Parameters<MailSender['send']>[0]): void {
    // Sin el destinatario ni el enlace en el log: son datos personales y un secreto.
    this.mail.send(message).catch((err: unknown) => {
      this.logger.error(
        `No se pudo enviar "${message.subject}": ${err instanceof Error ? err.message : 'error desconocido'}`,
      );
    });
  }
}
