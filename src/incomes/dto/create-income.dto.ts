import { Transform } from 'class-transformer';
import { IsBoolean, IsMongoId, IsString, MaxLength } from 'class-validator';
import {
  IsAmount,
  IsDescription,
  IsMovementDate,
  IsNotes,
  optional,
} from '../../common/dto/movement-fields';

export class CreateIncomeDto {
  @IsAmount()
  amount: number;

  @IsDescription()
  description: string;

  @IsMovementDate()
  date: string;

  @IsMongoId()
  categoryId: string;

  @IsBoolean()
  @optional()
  isRecurring?: boolean;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(80)
  @optional()
  bank?: string;

  @IsNotes()
  notes?: string;
}
