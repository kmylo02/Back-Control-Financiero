import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, ValidateIf } from 'class-validator';
import { THEME_PREFERENCES, type ThemePreference } from '../user.schema';

export class UpdatePreferencesDto {
  // Omitirlo deja el tema como está; `null` se rechaza (IsOptional lo dejaría pasar).
  @ApiPropertyOptional({ enum: THEME_PREFERENCES })
  @ValidateIf((_dto, value) => value !== undefined)
  @IsIn(THEME_PREFERENCES)
  themePreference?: ThemePreference;
}
