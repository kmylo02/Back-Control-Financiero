import type { Db, Migration, MigrationStore } from './migration';

export interface MigrationStatus {
  id: string;
  description: string;
  appliedAt: Date | null;
  /** false si está aplicada en la base pero no existe en el registro del código. */
  inRegistry: boolean;
}

export type Logger = (message: string) => void;

/**
 * Aplica y revierte migraciones en orden. Cada migración se registra como aplicada solo si su
 * `up` termina sin error; si falla, el proceso se detiene y no sigue con las siguientes.
 */
export class MigrationRunner {
  constructor(
    private readonly db: Db,
    private readonly store: MigrationStore,
    private readonly migrations: readonly Migration[],
    private readonly log: Logger = () => undefined,
  ) {
    const ids = migrations.map((m) => m.id);
    const sorted = [...ids].sort();
    if (ids.join('|') !== sorted.join('|')) {
      throw new Error(
        'Las migraciones del registro deben estar ordenadas por id',
      );
    }
    if (new Set(ids).size !== ids.length) {
      throw new Error('Hay ids de migración repetidos en el registro');
    }
  }

  async status(): Promise<MigrationStatus[]> {
    const applied = await this.store.listApplied();
    const appliedAt = new Map(applied.map((a) => [a.id, a.appliedAt]));
    const known = new Set(this.migrations.map((m) => m.id));

    const rows: MigrationStatus[] = this.migrations.map((m) => ({
      id: m.id,
      description: m.description,
      appliedAt: appliedAt.get(m.id) ?? null,
      inRegistry: true,
    }));
    for (const a of applied) {
      if (!known.has(a.id)) {
        rows.push({ ...a, inRegistry: false });
      }
    }
    return rows.sort((x, y) => x.id.localeCompare(y.id));
  }

  /** Aplica todas las pendientes, en orden. Devuelve los ids aplicados. */
  async up(): Promise<string[]> {
    return this.withLock(async () => {
      const appliedIds = new Set(
        (await this.store.listApplied()).map((a) => a.id),
      );
      const done: string[] = [];
      for (const migration of this.migrations) {
        if (appliedIds.has(migration.id)) continue;
        this.log(`↑ ${migration.id} — ${migration.description}`);
        await migration.up(this.db);
        await this.store.markApplied(migration);
        done.push(migration.id);
      }
      return done;
    });
  }

  /** Revierte las últimas `steps` migraciones aplicadas (por defecto una). */
  async down(steps = 1): Promise<string[]> {
    if (!Number.isInteger(steps) || steps < 1) {
      throw new Error('steps debe ser un entero mayor o igual a 1');
    }
    return this.withLock(async () => {
      const applied = await this.store.listApplied();
      const known = new Set(this.migrations.map((m) => m.id));
      const unknown = applied.filter((a) => !known.has(a.id)).map((a) => a.id);
      if (unknown.length > 0) {
        // Pasa al volver a una versión anterior del código: no se puede revertir lo que no
        // se conoce, y saltarlo dejaría la base en un estado intermedio sin avisar.
        throw new Error(
          `La base tiene migraciones aplicadas que no están en este código: ${unknown.join(', ')}. ` +
            'Revierte con la versión del código que las incluye.',
        );
      }

      const appliedIds = new Set(applied.map((a) => a.id));
      const toRevert = this.migrations
        .filter((m) => appliedIds.has(m.id))
        .reverse()
        .slice(0, steps);
      const done: string[] = [];
      for (const migration of toRevert) {
        this.log(`↓ ${migration.id} — ${migration.description}`);
        await migration.down(this.db);
        await this.store.markReverted(migration.id);
        done.push(migration.id);
      }
      return done;
    });
  }

  private async withLock<T>(work: () => Promise<T>): Promise<T> {
    const lock = await this.store.acquireLock();
    if (!lock.acquired) {
      throw new Error(
        `Otra ejecución de migraciones tiene el candado (${lock.owner}, desde ` +
          `${lock.lockedAt.toISOString()}). Si ese proceso ya no existe, el candado vence solo ` +
          'a los 30 minutos.',
      );
    }
    try {
      return await work();
    } finally {
      try {
        await this.store.releaseLock();
      } catch (releaseError) {
        // No reemplazar el error original de la migración con el de liberar el candado.
        const message =
          releaseError instanceof Error
            ? releaseError.message
            : String(releaseError);
        this.log(`No se pudo liberar el candado: ${message}`);
      }
    }
  }
}
