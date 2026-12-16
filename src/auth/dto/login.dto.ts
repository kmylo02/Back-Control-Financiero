import { IsEmail, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { NormalizeEmail } from '../../common/transforms/normalize-email';

export class LoginDto {
  @NormalizeEmail()
  @IsEmail()
  email: string;

  // Sin mínimo: las cuentas creadas con la regla vieja (6) siguen entrando. El máximo solo
  // evita que alguien mande megas a bcrypt.
  @IsString()
  @IsNotEmpty()
  @MaxLength(256)
  password: string;
}
