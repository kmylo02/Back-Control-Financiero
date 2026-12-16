/**
 * CLI de migraciones y diagnósticos de datos.
 *
 *   npm run migrate -- status
 *   npm run migrate -- up
 *   npm run migrate -- down [pasos]
 *   npm run migrate -- diagnose categories
 *   npm run migrate -- mark-dev            (marca una copia local como base de desarrollo)
 *
 * Reglas de seguridad (ver dev-marker.ts → checkPolicy):
 * - Lee MONGODB_URI del entorno o, si no está, del archivo .env. Nunca la imprime.
 * - Solo localhost/127.0.0.1/::1 son locales; otros hosts con MIGRATE_LOCAL_HOSTS.
 * - Base remota: exige --allow-remote, y para up/down además --confirm-db=<nombre de la base>.
 * - Base local: up/down exigen que la base tenga el marcador de desarrollo (protege contra
 *   túneles a producción que se ven como localhost).
 * Antes de correr contra producción: respaldo con mongodump.
 */
import { existsSync } from 'node:fs';
import mongoose from 'mongoose';
import { MigrationRunner } from './migration-runner';
import { MongoMigrationStore } from './mongo-migration-store';
import { describeMongoTarget, redactMongoCredentials } from './mongo-target';
import { MIGRATIONS } from './registry';
import { DIAGNOSTIC_NAMES, findDiagnostic } from './diagnostics/registry';
import {
  checkPolicy,
  hasDevMarker,
  markAsDevelopment,
  type Command,
} from './dev-marker';
import type { Db } from './migration';

const COMMANDS: readonly Command[] = [
  'status',
  'up',
  'down',
  'diagnose',
  'mark-dev',
];
const USAGE =
  'Uso: migrate <status | up | down [pasos] | diagnose <nombre> | mark-dev> ' +
  '[--allow-remote] [--confirm-db=<base>]';

function safeMessage(error: unknown, uri: string | undefined): string {
  // Los errores de parseo del driver pueden citar el usuario sin el prefijo mongodb://.
  if (error instanceof Error && error.name === 'MongoParseError') {
    return 'MONGODB_URI no es válida.';
  }
  const message = error instanceof Error ? error.message : String(error);
  return redactMongoCredentials(message, uri);
}

async function main(argv: string[]): Promise<number> {
  const allowRemote = argv.includes('--allow-remote');
  const confirmDb = argv
    .find((a) => a.startsWith('--confirm-db='))
    ?.slice('--confirm-db='.length);
  const [commandArg, arg] = argv.filter((a) => !a.startsWith('--'));
  const command = COMMANDS.find((c) => c === commandArg);
  if (!command) {
    console.error(USAGE);
    return 2;
  }

  let uri: string | undefined;
  let connected = false;
  try {
    if (!process.env.MONGODB_URI && existsSync('.env')) {
      process.loadEnvFile('.env');
    }
    uri = process.env.MONGODB_URI;
    if (!uri) {
      console.error('Falta MONGODB_URI (variable de entorno o archivo .env).');
      return 2;
    }

    const target = describeMongoTarget(uri);
    console.log(
      `Base: ${target.dbName} · ${target.isLocal ? 'local' : 'REMOTA'}`,
    );
    const policyInput = {
      command,
      isLocal: target.isLocal,
      dbName: target.dbName,
      allowRemote,
      confirmDb,
    };
    const before = checkPolicy(policyInput);
    if (!before.ok) {
      console.error(before.message);
      return 3;
    }

    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 10_000,
      directConnection: target.directConnection || undefined,
    });
    connected = true;
    const db = mongoose.connection.db;
    if (!db) throw new Error('No se obtuvo la base de datos de la conexión');

    const after = checkPolicy({
      ...policyInput,
      hasDevMarker: await hasDevMarker(db),
    });
    if (!after.ok) {
      console.error(after.message);
      return 3;
    }

    return await run(db, command, arg);
  } catch (error) {
    console.error(`Error: ${safeMessage(error, uri)}`);
    return 1;
  } finally {
    if (connected) await mongoose.disconnect();
  }
}

async function run(db: Db, command: Command, arg?: string): Promise<number> {
  const log = (m: string) => console.log(m);
  const runner = () =>
    new MigrationRunner(db, new MongoMigrationStore(db), MIGRATIONS, log);

  switch (command) {
    case 'status': {
      const rows = await runner().status();
      if (rows.length === 0) console.log('No hay migraciones registradas.');
      for (const r of rows) {
        const state = r.appliedAt
          ? `aplicada ${r.appliedAt.toISOString()}`
          : 'PENDIENTE';
        const warning = r.inRegistry ? '' : '  ⚠ NO ESTÁ EN ESTE CÓDIGO';
        console.log(`${r.id}  ${state}  — ${r.description}${warning}`);
      }
      return 0;
    }
    case 'up': {
      const done = await runner().up();
      console.log(
        done.length ? `Aplicadas: ${done.length}` : 'Nada pendiente.',
      );
      return 0;
    }
    case 'down': {
      const done = await runner().down(arg ? Number(arg) : 1);
      console.log(
        done.length ? `Revertidas: ${done.length}` : 'Nada que revertir.',
      );
      return 0;
    }
    case 'diagnose': {
      const diagnostic = findDiagnostic(arg);
      if (!diagnostic) {
        console.error(
          `Diagnósticos disponibles: ${DIAGNOSTIC_NAMES.join(', ')}`,
        );
        return 2;
      }
      console.log(JSON.stringify(await diagnostic(db), null, 2));
      return 0;
    }
    case 'mark-dev': {
      await markAsDevelopment(db);
      console.log('Base marcada como de desarrollo.');
      return 0;
    }
  }
}

// Último recurso: ningún error termina impreso crudo (podría incluir la URI).
const onFatal = (error: unknown) => {
  console.error(
    'Error inesperado:',
    safeMessage(error, process.env.MONGODB_URI),
  );
  process.exit(1);
};
process.on('uncaughtException', onFatal);
process.on('unhandledRejection', onFatal);

main(process.argv.slice(2)).then((code) => process.exit(code), onFatal);
