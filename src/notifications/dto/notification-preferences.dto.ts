import { IsBoolean, IsIn, IsOptional } from 'class-validator';
import { DUE_DAYS_OPTIONS } from '../notification-preference.schema';

/** Cualquier subconjunto de preferencias; lo que no se envía no cambia. */
export class UpdateNotificationPreferencesDto {
  @IsOptional() @IsBoolean() due?: boolean;
  @IsOptional() @IsBoolean() overdue?: boolean;
  @IsOptional() @IsBoolean() budget?: boolean;
  @IsOptional() @IsBoolean() recurring?: boolean;
  @IsOptional() @IsBoolean() email?: boolean;
  @IsOptional() @IsIn(DUE_DAYS_OPTIONS) dueDaysBefore?: 1 | 3 | 5;
}
