import type { Migration } from './migration';
import { categoriesIsActive } from './scripts/20261217-0900-categories-is-active';

/**
 * Registro de migraciones, en orden por id. Se listan a mano (no se leen del disco) para que
 * funcione igual con ts-node y con el build compilado en dist/.
 *
 * Para agregar una: crear src/migrations/scripts/<id>.ts que exporte un `Migration` y
 * agregarlo al final de esta lista.
 */
export const MIGRATIONS: readonly Migration[] = [categoriesIsActive];
