import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

/**
 * Dispositivo de confianza: lo que permite entrar con la huella sin guardar la contraseña
 * en el teléfono (hallazgo B1). El teléfono guarda un token aleatorio; aquí solo su hash.
 * El token NO rota en cada uso: vence tras 90 días sin usarse y se revoca al cambiar la contraseña.
 */
@Schema({ collection: 'trusted_devices', timestamps: true })
export class TrustedDevice {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  userId: Types.ObjectId;

  @Prop({ required: true })
  tokenHash: string;

  @Prop({ type: String, default: '' })
  name: string;

  @Prop({ type: String, required: true })
  platform: string;

  @Prop({ type: Date, required: true })
  lastUsedAt: Date;

  @Prop({ type: Date, default: null })
  revokedAt: Date | null;
}

export type TrustedDeviceDocument = HydratedDocument<TrustedDevice>;
export const TrustedDeviceSchema = SchemaFactory.createForClass(TrustedDevice);
