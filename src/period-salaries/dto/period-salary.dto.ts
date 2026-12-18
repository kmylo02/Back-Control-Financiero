import { Type } from 'class-transformer';
import { IsIn, IsInt, Max, Min } from 'class-validator';
import { IsAmount } from '../../common/dto/movement-fields';

/** Mes y periodo de un sueldo. El usuario nunca viaja en el cuerpo: sale del token. */
export class PeriodKeyQuery {
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  year: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  month: number;

  @Type(() => Number)
  @IsIn([1, 2], { message: 'El periodo debe ser 1 o 2' })
  periodIndex: 1 | 2;
}

export class SetPeriodSalaryDto {
  @IsInt()
  @Min(2000)
  @Max(2100)
  year: number;

  @IsInt()
  @Min(1)
  @Max(12)
  month: number;

  @IsIn([1, 2], { message: 'El periodo debe ser 1 o 2' })
  periodIndex: 1 | 2;

  @IsAmount()
  amount: number;
}
