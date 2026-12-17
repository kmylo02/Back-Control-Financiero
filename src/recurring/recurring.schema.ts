import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type RecurringDocument = Recurring & Document;

export enum RecurringMode {
  AUTO = 'auto',
  MANUAL = 'manual',
  TEMPLATE = 'template',
}

export enum RecurringType {
  EXPENSE = 'expense',
  INCOME = 'income',
}

@Schema({ timestamps: true })
export class Recurring {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ required: true, min: 0 })
  amount: number;

  @Prop({ type: Types.ObjectId, ref: 'Category', required: true })
  categoryId: Types.ObjectId;

  @Prop({ enum: RecurringMode, default: RecurringMode.MANUAL })
  mode: RecurringMode;

  @Prop({ enum: RecurringType, default: RecurringType.EXPENSE })
  type: RecurringType;

  /** 1–31. El 31 cae el último día de los meses más cortos. */
  @Prop({ default: 1, min: 1, max: 31 })
  dayOfMonth: number;

  /** Pausada = no genera nada. Las reglas no se borran. */
  @Prop({ default: true })
  isActive: boolean;

  @Prop({ type: Date, default: null })
  lastGeneratedAt: Date | null;

  /** "YYYY-MM" del último mes que se generó o confirmó (evita duplicar en el mismo mes). */
  @Prop({ type: String })
  lastGeneratedKey?: string;

  /** "YYYY-MM" del último mes en que se avisó (modo manual): un solo aviso por mes. */
  @Prop({ type: String })
  lastNotifiedKey?: string;

  @Prop({ trim: true, default: '' })
  notes: string;
}

export const RecurringSchema = SchemaFactory.createForClass(Recurring);
RecurringSchema.index({ userId: 1, isActive: 1 });
