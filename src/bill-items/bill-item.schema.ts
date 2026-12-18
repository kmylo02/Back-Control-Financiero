import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type BillItemDocument = BillItem & Document;

export enum BillStatus {
  PENDING = 'pending',
  PAID = 'paid',
}

@Schema({ timestamps: true })
export class BillItem {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ required: true, min: 0 })
  amount: number;

  @Prop({ type: Types.ObjectId, ref: 'Category' })
  categoryId?: Types.ObjectId;

  @Prop({ required: true, min: 1, max: 31 })
  dueDay: number;

  @Prop({ required: true })
  year: number;

  @Prop({ required: true, min: 1, max: 12 })
  month: number;

  @Prop({ enum: BillStatus, default: BillStatus.PENDING })
  status: BillStatus;

  @Prop()
  paidAt?: Date;

  @Prop({ default: false })
  isRecurring: boolean;

  @Prop({ default: '' })
  notes: string;

  /** Pago del mes anterior del que se copió ("Traer recurrentes"). Evita copias dobles. */
  @Prop({ type: Types.ObjectId })
  recurringSourceId?: Types.ObjectId;

  /** Regla recurrente que generó este pago (a lo más uno por regla y mes). */
  @Prop({ type: Types.ObjectId })
  recurringId?: Types.ObjectId;

  /** Día pedido originalmente: un pago del 31 vuelve al 31 en los meses que lo tienen. */
  @Prop({ min: 1, max: 31 })
  preferredDay?: number;

  /**
   * Fase 11: sueldo (1 o 2) con el que se paga, fijado a mano. Ausente = automático según el
   * día de vencimiento. Se ignora si la configuración de cobro ya no tiene ese periodo.
   */
  @Prop({ type: Number, enum: [1, 2] })
  periodOverride?: 1 | 2;
}

export const BillItemSchema = SchemaFactory.createForClass(BillItem);

// Listado por usuario y mes.
BillItemSchema.index({ userId: 1, year: 1, month: 1 });
// Una sola generación por regla y mes, aunque el proceso corra dos veces.
BillItemSchema.index(
  { userId: 1, recurringId: 1, year: 1, month: 1 },
  {
    unique: true,
    partialFilterExpression: { recurringId: { $exists: true } },
  },
);
// Una sola copia por pago de origen y mes, aunque lleguen dos peticiones a la vez.
BillItemSchema.index(
  { userId: 1, recurringSourceId: 1, year: 1, month: 1 },
  {
    unique: true,
    partialFilterExpression: { recurringSourceId: { $exists: true } },
  },
);
