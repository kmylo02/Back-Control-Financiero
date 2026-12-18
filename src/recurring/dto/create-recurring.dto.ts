import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { IsAmount, IsNotes, optional } from '../../common/dto/movement-fields';
import { RecurringMode, RecurringType } from '../recurring.schema';

/** Regla que llena la agenda (o los ingresos) cada mes. */
export class CreateRecurringDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty({ message: 'Escribe un nombre' })
  @MaxLength(120, { message: 'El nombre no puede pasar de 120 caracteres' })
  name: string;

  @IsAmount()
  amount: number;

  @IsMongoId()
  categoryId: string;

  @IsEnum(RecurringMode)
  @optional()
  mode?: RecurringMode;

  @IsEnum(RecurringType)
  @optional()
  type?: RecurringType;

  @IsInt({ message: 'El día del mes debe ser un número entero' })
  @Min(1, { message: 'El día del mes va de 1 a 31' })
  @Max(31, { message: 'El día del mes va de 1 a 31' })
  @optional()
  dayOfMonth?: number;

  @IsBoolean()
  @optional()
  isActive?: boolean;

  @IsNotes()
  notes?: string;
}

export class SetRecurringStatusDto {
  @IsBoolean()
  isActive: boolean;
}

/** Al confirmar un recurrente manual se puede ajustar el monto de este mes. */
export class ActivateRecurringDto {
  @IsAmount()
  @optional()
  amount?: number;
}
