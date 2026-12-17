import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsNotEmpty,
  IsNumber,
  IsPositive,
  IsString,
  Max,
  MaxLength,
  ValidateIf,
  ValidateBy,
} from 'class-validator';

/** Tope de un monto (evita desbordes y datos absurdos): un billón. */
export const MAX_AMOUNT = 1_000_000_000_000;

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** Opcional: puede faltar, pero `null` no vale (se valida y se rechaza con 400). */
export const optional = () =>
  ValidateIf((_: unknown, value: unknown) => value !== undefined);

/** Monto > 0 con hasta 2 decimales. La app envía enteros; la API acepta centavos por compatibilidad. */
export function IsAmount(): PropertyDecorator {
  return (target, key) => {
    IsNumber(
      { maxDecimalPlaces: 2 },
      { message: 'El monto debe ser un número' },
    )(target, key);
    IsPositive({ message: 'El monto debe ser mayor a cero' })(target, key);
    Max(MAX_AMOUNT, { message: 'El monto es demasiado grande' })(target, key);
  };
}

/** Descripción obligatoria, sin espacios sobrantes, hasta 120 caracteres. */
export function IsDescription(): PropertyDecorator {
  return (target, key) => {
    Transform(trim)(target, key);
    IsString()(target, key);
    IsNotEmpty({ message: 'Escribe una descripción' })(target, key);
    MaxLength(120, {
      message: 'La descripción no puede pasar de 120 caracteres',
    })(target, key);
  };
}

/** Notas opcionales, hasta 500 caracteres. */
export function IsNotes(): PropertyDecorator {
  return (target, key) => {
    Transform(trim)(target, key);
    optional()(target, key);
    IsString()(target, key);
    MaxLength(500, { message: 'Las notas no pueden pasar de 500 caracteres' })(
      target,
      key,
    );
  };
}

const MIN_YEAR = 2000;
const MAX_YEAR = 2100;

/** Fecha real (no '2026-02-31') entre 2000 y 2100, en ISO (YYYY-MM-DD o con hora). */
export function IsMovementDate(): PropertyDecorator {
  return (target, key) => {
    // La fecha es un día de calendario: si llega con hora se queda con el día (evita corrimientos).
    Transform(({ value }: { value: unknown }) =>
      typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value)
        ? value.slice(0, 10)
        : value,
    )(target, key);
    IsDateString({}, { message: 'La fecha no es válida' })(target, key);
    ValidateBy({
      name: 'isMovementDate',
      validator: {
        validate: (value: unknown): boolean => {
          if (typeof value !== 'string') return false;
          const time = new Date(value).getTime();
          if (Number.isNaN(time)) return false;
          const year = new Date(time).getUTCFullYear();
          if (year < MIN_YEAR || year > MAX_YEAR) return false;
          // Un día que no existe se desplazaría al mes siguiente: se compara la parte de fecha.
          const day = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
          if (!day) return false;
          const back = new Date(Date.UTC(+day[1], +day[2] - 1, +day[3]));
          return (
            back.getUTCFullYear() === +day[1] &&
            back.getUTCMonth() === +day[2] - 1 &&
            back.getUTCDate() === +day[3]
          );
        },
        defaultMessage: () => 'La fecha no es válida',
      },
    })(target, key);
  };
}
