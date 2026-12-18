import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

/** Cuánto se guarda un token después de creado (para contar intentos y auditar). */
export const RESET_TOKEN_RETENTION_SECONDS = 24 * 60 * 60;

/** Solicitud de recuperación de contraseña. Solo se guarda el hash del token (§5.1). */
@Schema({
  collection: 'password_reset_tokens',
  timestamps: { createdAt: true, updatedAt: false },
})
export class PasswordResetToken {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  userId: Types.ObjectId;

  @Prop({ required: true, unique: true })
  tokenHash: string;

  @Prop({ required: true })
  expiresAt: Date;

  /** Momento en que se usó, o en que quedó invalidado por una solicitud más nueva. */
  @Prop({ type: Date, default: null })
  usedAt: Date | null;

  createdAt: Date;
}

export type PasswordResetTokenDocument = HydratedDocument<PasswordResetToken>;

export const PasswordResetTokenSchema =
  SchemaFactory.createForClass(PasswordResetToken);

// Mongo borra solo los documentos un día después de creados.
PasswordResetTokenSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: RESET_TOKEN_RETENTION_SECONDS },
);
