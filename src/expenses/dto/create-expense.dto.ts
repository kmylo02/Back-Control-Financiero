import { IsMongoId, IsEnum, IsBoolean } from 'class-validator';
import {
  IsAmount,
  IsDescription,
  IsMovementDate,
  IsNotes,
  optional,
} from '../../common/dto/movement-fields';
import { ExpenseMode } from '../expense.schema';

export class CreateExpenseDto {
  @IsAmount()
  amount: number;

  @IsDescription()
  description: string;

  @IsMovementDate()
  date: string;

  @IsMongoId()
  categoryId: string;

  @IsEnum(ExpenseMode)
  @optional()
  mode?: ExpenseMode;

  @IsBoolean()
  @optional()
  isRecurring?: boolean;

  @IsNotes()
  notes?: string;
}
