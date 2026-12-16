import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  hashSecretToken,
  isSecretTokenFormat,
  newSecretToken,
} from '../secret-token';
import { TrustedDevice, TrustedDeviceDocument } from './trusted-device.schema';

/** Un dispositivo sin usarse este tiempo deja de servir (hay que entrar con contraseña). */
export const DEVICE_IDLE_DAYS = 90;
/** Máximo de dispositivos activos por usuario; al pasarse se retira el menos usado. */
export const MAX_DEVICES_PER_USER = 5;

export interface DeviceCredential {
  deviceId: string;
  deviceToken: string;
}

@Injectable()
export class DevicesService {
  constructor(
    @InjectModel(TrustedDevice.name)
    private readonly devices: Model<TrustedDeviceDocument>,
  ) {}

  async register(
    userId: string,
    info: { name?: string; platform: string },
  ): Promise<DeviceCredential> {
    const owner = new Types.ObjectId(userId);
    const active = await this.devices
      .find({ userId: owner, revokedAt: null })
      .sort({ lastUsedAt: 1 })
      .select('_id')
      .lean()
      .exec();
    const excess = active.length - (MAX_DEVICES_PER_USER - 1);
    if (excess > 0) {
      await this.devices.updateMany(
        { _id: { $in: active.slice(0, excess).map((d) => d._id) } },
        { $set: { revokedAt: new Date() } },
      );
    }

    const { token, hash } = newSecretToken();
    const device = await this.devices.create({
      userId: owner,
      tokenHash: hash,
      name: info.name?.trim() ?? '',
      platform: info.platform,
      lastUsedAt: new Date(),
    });
    return { deviceId: String(device._id), deviceToken: token };
  }

  /**
   * Comprueba el token del dispositivo y devuelve el dueño, o null si no sirve (token
   * distinto, dispositivo revocado o sin uso por DEVICE_IDLE_DAYS). Cada uso renueva el plazo.
   *
   * El token no rota en cada uso: guardar uno nuevo en el almacén protegido por huella exige
   * otra confirmación biométrica en el teléfono, y si esa escritura fallara la persona
   * quedaría fuera. Lo protegen su entropía (256 bits), que solo se lee con la huella, la
   * revocación por dispositivo y su invalidación al cambiar la contraseña.
   */
  async redeem(deviceId: string, token: string): Promise<string | null> {
    if (!Types.ObjectId.isValid(deviceId) || !isSecretTokenFormat(token)) {
      return null;
    }
    const now = new Date();
    const cutoff = new Date(now.getTime() - DEVICE_IDLE_DAYS * 86_400_000);
    const device = await this.devices
      .findOneAndUpdate(
        {
          _id: deviceId,
          tokenHash: hashSecretToken(token),
          revokedAt: null,
          lastUsedAt: { $gt: cutoff },
        },
        { $set: { lastUsedAt: now } },
        { returnDocument: 'after' },
      )
      .select('userId')
      .exec();
    return device ? String(device.userId) : null;
  }

  /** Quita un dispositivo del usuario (desactivar la huella). Idempotente. */
  async revoke(userId: string, deviceId: string): Promise<void> {
    if (!Types.ObjectId.isValid(deviceId)) return;
    await this.devices.updateOne(
      { _id: deviceId, userId: new Types.ObjectId(userId), revokedAt: null },
      { $set: { revokedAt: new Date() } },
    );
  }

  async revokeAll(userId: string): Promise<void> {
    await this.devices.updateMany(
      { userId: new Types.ObjectId(userId), revokedAt: null },
      { $set: { revokedAt: new Date() } },
    );
  }
}
