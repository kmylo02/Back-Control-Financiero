import type { Db } from './migration';

/**
 * Marcador de base de desarrollo.
 *
 * Mirar el host de la URI no basta: un túnel SSH o un port-forward a localhost puede llegar a
 * producción. Por eso, para escribir (up/down) en una base que parece local, la base debe tener
 * este documento, que solo se crea a mano con `npm run migrate -- mark-dev` sobre una copia
 * local (por ejemplo, después de restaurar un respaldo). Producción nunca lo tiene.
 */
const COLLECTION = '_cf_env';
const ID = 'environment';

interface MarkerDoc {
  _id: string;
  kind: 'development';
  markedAt: Date;
}

export async function hasDevMarker(db: Db): Promise<boolean> {
  const doc = await db
    .collection<MarkerDoc>(COLLECTION)
    .findOne({ _id: ID, kind: 'development' });
  return doc !== null;
}

export async function markAsDevelopment(db: Db): Promise<void> {
  await db
    .collection<MarkerDoc>(COLLECTION)
    .updateOne(
      { _id: ID },
      { $set: { kind: 'development', markedAt: new Date() } },
      { upsert: true },
    );
}

export type Command = 'status' | 'up' | 'down' | 'diagnose' | 'mark-dev';

const READ_ONLY: ReadonlySet<Command> = new Set(['status', 'diagnose']);

export interface PolicyInput {
  command: Command;
  isLocal: boolean;
  dbName: string;
  allowRemote: boolean;
  confirmDb: string | undefined;
  /** undefined antes de conectar. */
  hasDevMarker?: boolean;
}

export type PolicyResult = { ok: true } | { ok: false; message: string };

/**
 * Reglas para decidir si un comando puede correr. Se evalúa dos veces: antes de conectar
 * (sin hasDevMarker) y después (con hasDevMarker).
 */
export function checkPolicy(input: PolicyInput): PolicyResult {
  const { command, isLocal, dbName, allowRemote, confirmDb } = input;

  if (command === 'mark-dev') {
    return isLocal
      ? { ok: true }
      : { ok: false, message: 'mark-dev solo se permite en una base local.' };
  }

  if (!isLocal) {
    if (!allowRemote) {
      return {
        ok: false,
        message:
          'La base es remota. Para correr contra ella agrega --allow-remote, ' +
          'después de haber hecho un respaldo.',
      };
    }
    if (!READ_ONLY.has(command) && confirmDb !== dbName) {
      return {
        ok: false,
        message: `Para escribir en una base remota confirma su nombre: --confirm-db=${dbName}`,
      };
    }
    return { ok: true };
  }

  if (!READ_ONLY.has(command) && input.hasDevMarker === false) {
    return {
      ok: false,
      message:
        'La base parece local pero no está marcada como de desarrollo. Si de verdad es una ' +
        'copia local (no un túnel a producción), márcala con: npm run migrate -- mark-dev',
    };
  }
  return { ok: true };
}
