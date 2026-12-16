import { IsBoolean, IsIn, IsOptional } from 'class-validator';
import { CategoryType } from '../category.schema';

export class SetCategoryStatusDto {
  @IsBoolean()
  isActive: boolean;
}

/** Filtros de GET /categories (llegan como texto en la URL). */
export class ListCategoriesQuery {
  @IsIn(Object.values(CategoryType))
  @IsOptional()
  type?: CategoryType;

  @IsIn(['true', 'false'])
  @IsOptional()
  active?: 'true' | 'false';
}
