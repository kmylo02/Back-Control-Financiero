import { Transform } from 'class-transformer';
import {
  IsString,
  IsEnum,
  ValidateIf,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { CategoryType } from '../category.schema';

/** Campo opcional: puede faltar, pero `null` no vale (se valida y se rechaza con 400). */
const optional = () =>
  ValidateIf((_: unknown, value: unknown) => value !== undefined);

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class CreateCategoryDto {
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'El nombre debe tener al menos 2 caracteres' })
  @MaxLength(40, { message: 'El nombre no puede pasar de 40 caracteres' })
  name: string;

  @IsEnum(CategoryType)
  @optional()
  type?: CategoryType;

  @IsString()
  @Matches(/^[a-z0-9-]{1,40}$/, { message: 'Ícono inválido' })
  @optional()
  icon?: string;

  @Matches(/^#[0-9a-fA-F]{6}$/, { message: 'El color debe ser un hex #RRGGBB' })
  @optional()
  color?: string;
}
