import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { IsAmount, IsNotes, optional } from '../../common/dto/movement-fields';

/** Pago de la agenda: un compromiso con fecha de pago dentro de un mes. */
export class CreateBillItemDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty({ message: 'Escribe un nombre' })
  @MaxLength(120, { message: 'El nombre no puede pasar de 120 caracteres' })
  name: string;

  @IsAmount()
  amount: number;

  /** `null` quita la categoría del pago ("Sin categoría"). */
  @IsMongoId()
  @ValidateIf(
    (_: unknown, value: unknown) => value !== undefined && value !== null,
  )
  categoryId?: string | null;

  @IsInt()
  @Min(1)
  @Max(31)
  dueDay: number;

  @IsInt()
  @Min(2000)
  @Max(2100)
  year: number;

  @IsInt()
  @Min(1)
  @Max(12)
  month: number;

  /** "Repetir cada mes": el pago se trae a los meses siguientes. */
  @IsBoolean()
  @optional()
  isRecurring?: boolean;

  /** "Ya está pagado": se guarda como pagado con la fecha de hoy. */
  @IsBoolean()
  @optional()
  paid?: boolean;

  @IsNotes()
  notes?: string;
}

export class SetPaidDto {
  @IsBoolean()
  paid: boolean;
}

export class MonthBody {
  @IsInt()
  @Min(2000)
  @Max(2100)
  year: number;

  @IsInt()
  @Min(1)
  @Max(12)
  month: number;
}
