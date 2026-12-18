import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type PeriodSalaryDocument = PeriodSalary & Document;

/** Sueldo que el usuario espera cobrar en un periodo de pago de un mes (Fase 11). */
@Schema({ timestamps: true })
export class PeriodSalary {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ required: true, min: 2000, max: 2100 })
  year: number;

  @Prop({ required: true, min: 1, max: 12 })
  month: number;

  /** 1 = primer sueldo del mes, 2 = segundo (solo quincenal). */
  @Prop({ required: true, enum: [1, 2] })
  periodIndex: 1 | 2;

  @Prop({ required: true, min: 0 })
  amount: number;
}

export const PeriodSalarySchema = SchemaFactory.createForClass(PeriodSalary);
// Un solo sueldo por usuario, mes y periodo (también cubre el listado por mes).
PeriodSalarySchema.index(
  { userId: 1, year: 1, month: 1, periodIndex: 1 },
  { unique: true },
);
