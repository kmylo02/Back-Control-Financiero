import { IsString, MaxLength } from 'class-validator';
import { IsNewPassword } from '../password-policy';

export class ResetPasswordDto {
  // El formato se revisa en el servicio: un token mal formado responde igual que uno vencido.
  @IsString()
  @MaxLength(128)
  token: string;

  @IsNewPassword()
  password: string;
}

export class ValidateResetTokenQuery {
  @IsString()
  @MaxLength(128)
  token: string;
}
