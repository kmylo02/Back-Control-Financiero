import { hostname } from 'node:os';
import type {
  AppliedMigration,
  Db,
  LockResult,
  Migration,
  MigrationStore,
} from './migration';

const MIGRATIONS = 'migrations';
const LOCK = 'migrations_lock';
const LOCK_ID = 'migrations';
/**
 * Un candado más viejo que esto se considera abandonado (proceso que murió con Ctrl+C, un
 * reinicio del contenedor o falta de memoria) y se puede retomar. Las migraciones de este
 * proyecto duran segundos; si alguna fuera a tardar más, subir este valor.
 */
export const LOCK_TTL_MS = 30 * 60 * 1000;

interface MigrationDoc {
  _id: string;
  description: string;
  appliedAt: Date;
}

interface LockDoc {
  _id: string;
  owner: string;
  lockedAt: Date;
}

/** Registra las migraciones aplicadas en la colección `migrations`. */
export class MongoMigrationStore implements MigrationStore {
  private readonly owner = `${hostname()}:${process.pid}`;

  constructor(private readonly db: Db) {}

  async listApplied(): Promise<AppliedMigration[]> {
    const docs = await this.db
      .collection<MigrationDoc>(MIGRATIONS)
      .find()
      .sort({ _id: 1 })
      .toArray();
    return docs.map((d) => ({
      id: d._id,
      description: d.description,
      appliedAt: d.appliedAt,
    }));
  }

  async markApplied(migration: Migration): Promise<void> {
    await this.db.collection<MigrationDoc>(MIGRATIONS).insertOne({
      _id: migration.id,
      description: migration.description,
      appliedAt: new Date(),
    });
  }

  async markReverted(id: string): Promise<void> {
    await this.db.collection<MigrationDoc>(MIGRATIONS).deleteOne({ _id: id });
  }

  async acquireLock(): Promise<LockResult> {
    const locks = this.db.collection<LockDoc>(LOCK);
    const now = new Date();
    try {
      // Si no hay candado, el upsert lo crea. Si hay uno vencido, el filtro lo encuentra y se
      // retoma. Si hay uno vigente, el filtro no coincide, el upsert intenta insertar el mismo
      // _id y Mongo lo rechaza por clave duplicada: solo un proceso gana.
      await locks.updateOne(
        {
          _id: LOCK_ID,
          lockedAt: { $lt: new Date(now.getTime() - LOCK_TTL_MS) },
        },
        { $set: { owner: this.owner, lockedAt: now } },
        { upsert: true },
      );
      return { acquired: true };
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      const current = await locks.findOne({ _id: LOCK_ID });
      return {
        acquired: false,
        owner: current?.owner ?? 'desconocido',
        lockedAt: current?.lockedAt ?? now,
      };
    }
  }

  async releaseLock(): Promise<void> {
    await this.db
      .collection<LockDoc>(LOCK)
      .deleteOne({ _id: LOCK_ID, owner: this.owner });
  }
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 11000
  );
}
