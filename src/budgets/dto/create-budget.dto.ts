import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsMongoId,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { IsAmount, optional } from '../../common/dto/movement-fields';

export class CategoryLimitDto {
  @IsMongoId()
  categoryId: string;

  @IsAmount()
  limit: number;
}

export class CreateBudgetDto {
  @IsInt()
  @Min(2000)
  @Max(2100)
  year: number;

  @IsInt()
  @Min(1)
  @Max(12)
  month: number;

  @IsAmount()
  totalLimit: number;

  /** Si se omite, se conservan los límites por categoría que ya tenía el mes. */
  @IsArray()
  @ArrayMaxSize(100)
  @optional()
  @ValidateNested({ each: true })
  @Type(() => CategoryLimitDto)
  categoryLimits?: CategoryLimitDto[];
}
