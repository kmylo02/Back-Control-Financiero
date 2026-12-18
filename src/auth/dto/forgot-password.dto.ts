import { IsEmail, MaxLength } from 'class-validator';
import { NormalizeEmail } from '../../common/transforms/normalize-email';

export class ForgotPasswordDto {
  @NormalizeEmail()
  @IsEmail()
  @MaxLength(254)
  email: string;
}
