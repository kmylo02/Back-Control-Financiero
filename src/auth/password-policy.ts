import { applyDecorators } from '@nestjs/common';
import {
  IsString,
  MinLength,
  ValidateBy,
  ValidationOptions,
} from 'class-validator';

/** Mínimo para contraseñas nuevas (registro y cambio). Las viejas más cortas siguen entrando. */
export const PASSWORD_MIN_LENGTH = 8;

/** bcrypt ignora todo lo que pase de 72 bytes: más largo daría una falsa sensación de seguridad. */
export const PASSWORD_MAX_BYTES = 72;

export const PASSWORD_MIN_MESSAGE = `La contraseña debe tener al menos ${PASSWORD_MIN_LENGTH} caracteres`;
export const PASSWORD_MAX_MESSAGE =
  'La contraseña es demasiado larga (máximo 72 bytes; unos 72 caracteres sin tildes)';

function MaxBytes(max: number, options?: ValidationOptions) {
  return ValidateBy(
    {
      name: 'maxBytes',
      constraints: [max],
      validator: {
        validate: (value: unknown) =>
          typeof value === 'string' && Buffer.byteLength(value, 'utf8') <= max,
      },
    },
    options,
  );
}

/** Reglas de una contraseña nueva. */
export function IsNewPassword() {
  return applyDecorators(
    IsString(),
    MinLength(PASSWORD_MIN_LENGTH, { message: PASSWORD_MIN_MESSAGE }),
    MaxBytes(PASSWORD_MAX_BYTES, { message: PASSWORD_MAX_MESSAGE }),
  );
}
