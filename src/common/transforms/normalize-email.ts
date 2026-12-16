import { Transform } from 'class-transformer';

/**
 * Forma canónica de un correo: sin espacios alrededor y en minúsculas. El esquema de User ya
 * guarda el correo en minúsculas; sin esto, "Ana@x.com" no encontraba a "ana@x.com" al entrar
 * y al registrarse chocaba con el índice único (500 en vez de 409).
 */
export function normalizeEmail(value: unknown): unknown {
  return typeof value === 'string' ? value.trim().toLowerCase() : value;
}

/** Decorador para DTOs: normaliza el correo antes de validarlo. */
export const NormalizeEmail = () =>
  Transform(({ value }: { value: unknown }) => normalizeEmail(value));
