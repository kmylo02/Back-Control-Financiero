import type { Db } from '../migration';
import { diagnoseCategories } from './categories.diagnostic';

type Diagnostic = (db: Db) => Promise<unknown>;

/** Diagnósticos de solo lectura disponibles en `npm run migrate -- diagnose <nombre>`. */
const DIAGNOSTICS = new Map<string, Diagnostic>([
  ['categories', diagnoseCategories],
]);

export const DIAGNOSTIC_NAMES = [...DIAGNOSTICS.keys()];

/**
 * Busca un diagnóstico por nombre. Es un Map (no un objeto literal) para que nombres como
 * `constructor` o `toString` no resuelvan a funciones heredadas del prototipo, que podrían
 * serializar el objeto `db` (con la cadena de conexión) por consola.
 */
export function findDiagnostic(
  name: string | undefined,
): Diagnostic | undefined {
  return name === undefined ? undefined : DIAGNOSTICS.get(name);
}
