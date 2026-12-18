import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
  IsPositive,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { MAX_AMOUNT } from '../../common/dto/movement-fields';
import {
  PAY_FREQUENCIES,
  THEME_PREFERENCES,
  type PayFrequencyValue,
  type ThemePreference,
} from '../user.schema';

const defined = (_dto: unknown, value: unknown): boolean => value !== undefined;

export class UpdatePreferencesDto {
  // Omitirlo deja el tema como está; `null` se rechaza (IsOptional lo dejaría pasar).
  @ApiPropertyOptional({ enum: THEME_PREFERENCES })
  @ValidateIf(defined)
  @IsIn(THEME_PREFERENCES)
  themePreference?: ThemePreference;

  /** Se envía junto con `payDays`: la validación cruzada (cantidad, orden) la hace el servicio. */
  @ApiPropertyOptional({ enum: PAY_FREQUENCIES })
  @ValidateIf(defined)
  @IsIn(PAY_FREQUENCIES)
  payFrequency?: PayFrequencyValue;

  @ApiPropertyOptional({ type: [Number], example: [15, 30] })
  @ValidateIf(defined)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(2)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(31, { each: true })
  payDays?: number[];

  /** Sueldo por defecto de cada periodo (vacío = sin sueldo por defecto). */
  @ApiPropertyOptional({ type: [Number] })
  @ValidateIf(defined)
  @IsArray()
  @ArrayMaxSize(2)
  @IsNumber({ maxDecimalPlaces: 2 }, { each: true })
  @IsPositive({ each: true })
  @Max(MAX_AMOUNT, { each: true })
  defaultSalaries?: number[];
}
