import {
  Equals,
  IsEmail,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { NormalizeEmail } from '../../common/transforms/normalize-email';
import { IsNewPassword } from '../password-policy';

export class RegisterDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name: string;

  @NormalizeEmail()
  @IsEmail()
  @MaxLength(254)
  email: string;

  @IsNewPassword()
  password: string;

  /**
   * Aceptación de términos y privacidad (versiones vigentes del servidor).
   * Opcional solo por compatibilidad: las apps publicadas antes del rediseño no lo envían.
   * Esas cuentas quedan con la aceptación pendiente y se les pide al iniciar sesión.
   * Si se envía, tiene que ser `true`.
   */
  @IsOptional()
  @Equals(true, {
    message: 'Debes aceptar los términos y la política de privacidad',
  })
  acceptTerms?: boolean;
}
