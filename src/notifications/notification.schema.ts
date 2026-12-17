import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type NotificationDocument = Notification & Document;

export enum NotificationType {
  BUDGET_WARNING = 'budget_warning',
  BUDGET_EXCEEDED = 'budget_exceeded',
  RECURRING_PENDING = 'recurring_pending',
  /** Ya no se genera; se conserva para leer avisos antiguos. */
  MONTHLY_SUMMARY = 'monthly_summary',
  NO_RECORDS = 'no_records',
  PAYMENT_DUE = 'payment_due',
  PAYMENT_OVERDUE = 'payment_overdue',
  RECURRING_GENERATED = 'recurring_generated',
  NEW_DEVICE = 'new_device',
}

@Schema({ timestamps: true })
export class Notification {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ required: true, enum: NotificationType })
  type: NotificationType;

  @Prop({ required: true })
  title: string;

  @Prop({ required: true })
  message: string;

  /** Ruta de la web a la que lleva el aviso (por ejemplo `/agenda`). */
  @Prop({ type: String, default: null })
  link: string | null;

  @Prop({ default: false })
  read: boolean;

  @Prop({ type: Date, default: null })
  readAt: Date | null;

  /** Identifica la alerta para no crearla dos veces (mismo usuario y misma clave). */
  @Prop({ type: String })
  dedupeKey?: string;

  @Prop({ type: Object, default: null })
  metadata: Record<string, unknown> | null;
}

export const NotificationSchema = SchemaFactory.createForClass(Notification);
NotificationSchema.index({ userId: 1, read: 1, createdAt: -1 });
NotificationSchema.index(
  { userId: 1, dedupeKey: 1 },
  { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } },
);
