import type { mongo } from 'mongoose';

export type Db = mongo.Db;

/**
 * Una migración de datos. Reglas del proyecto:
 * - Retrocompatible: el código desplegado antes de correrla debe seguir funcionando después.
 * - Reversible: `down` deshace exactamente lo que hizo `up`.
 * - Nunca borra datos de usuario. Si hay que "quitar" algo, se marca o se mueve.
 * - Idempotente: correr `up` dos veces no debe romper nada.
 */
export interface Migration {
  /** Único y ordenable: AAAAMMDD-HHMM-descripcion-corta */
  id: string;
  description: string;
  up(db: Db): Promise<void>;
  down(db: Db): Promise<void>;
}

export interface AppliedMigration {
  id: string;
  description: string;
  appliedAt: Date;
}

export type LockResult =
  | { acquired: true }
  | { acquired: false; owner: string; lockedAt: Date };

/** Dónde se registra qué migraciones están aplicadas (Mongo en producción, memoria en tests). */
export interface MigrationStore {
  listApplied(): Promise<AppliedMigration[]>;
  markApplied(migration: Migration): Promise<void>;
  markReverted(id: string): Promise<void>;
  /**
   * Toma el candado. Si otro proceso lo tiene y no ha vencido, devuelve quién y desde cuándo.
   * Un candado vencido (proceso que murió a mitad de camino) se puede retomar.
   */
  acquireLock(): Promise<LockResult>;
  /** Suelta el candado solo si es de este proceso. */
  releaseLock(): Promise<void>;
}
