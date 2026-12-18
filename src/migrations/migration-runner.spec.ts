import type {
  AppliedMigration,
  Db,
  LockResult,
  Migration,
  MigrationStore,
} from './migration';
import { MigrationRunner } from './migration-runner';

class InMemoryStore implements MigrationStore {
  applied: AppliedMigration[] = [];
  locked = false;

  listApplied(): Promise<AppliedMigration[]> {
    return Promise.resolve([...this.applied]);
  }
  markApplied(m: Migration): Promise<void> {
    this.applied.push({
      id: m.id,
      description: m.description,
      appliedAt: new Date(),
    });
    return Promise.resolve();
  }
  markReverted(id: string): Promise<void> {
    this.applied = this.applied.filter((a) => a.id !== id);
    return Promise.resolve();
  }
  failRelease = false;

  acquireLock(): Promise<LockResult> {
    if (this.locked) {
      return Promise.resolve({
        acquired: false,
        owner: 'otra-maquina:123',
        lockedAt: new Date('2026-12-16T10:00:00Z'),
      });
    }
    this.locked = true;
    return Promise.resolve({ acquired: true });
  }
  releaseLock(): Promise<void> {
    if (this.failRelease) return Promise.reject(new Error('red caída'));
    this.locked = false;
    return Promise.resolve();
  }
}

const db = {} as Db;

function fakeMigration(id: string, calls: string[], failUp = false): Migration {
  return {
    id,
    description: `migración ${id}`,
    up: () => {
      calls.push(`up:${id}`);
      return failUp
        ? Promise.reject(new Error(`falla ${id}`))
        : Promise.resolve();
    },
    down: () => {
      calls.push(`down:${id}`);
      return Promise.resolve();
    },
  };
}

describe('MigrationRunner', () => {
  let store: InMemoryStore;
  let calls: string[];

  beforeEach(() => {
    store = new InMemoryStore();
    calls = [];
  });

  it('aplica las pendientes en orden y no repite las ya aplicadas', async () => {
    const migrations = ['001', '002', '003'].map((id) =>
      fakeMigration(id, calls),
    );
    const runner = new MigrationRunner(db, store, migrations);

    expect(await runner.up()).toEqual(['001', '002', '003']);
    expect(await runner.up()).toEqual([]);
    expect(calls).toEqual(['up:001', 'up:002', 'up:003']);
  });

  it('se detiene en la primera que falla y no la registra como aplicada', async () => {
    const migrations = [
      fakeMigration('001', calls),
      fakeMigration('002', calls, true),
      fakeMigration('003', calls),
    ];
    const runner = new MigrationRunner(db, store, migrations);

    await expect(runner.up()).rejects.toThrow('falla 002');
    expect(store.applied.map((a) => a.id)).toEqual(['001']);
    expect(calls).not.toContain('up:003');
    expect(store.locked).toBe(false);
  });

  it('down revierte desde la última aplicada', async () => {
    const migrations = ['001', '002', '003'].map((id) =>
      fakeMigration(id, calls),
    );
    const runner = new MigrationRunner(db, store, migrations);
    await runner.up();

    expect(await runner.down(2)).toEqual(['003', '002']);
    expect(store.applied.map((a) => a.id)).toEqual(['001']);
  });

  it('status marca pendientes y aplicadas', async () => {
    const migrations = ['001', '002'].map((id) => fakeMigration(id, calls));
    await store.markApplied(migrations[0]);
    const runner = new MigrationRunner(db, store, migrations);

    const status = await runner.status();
    expect(status[0].appliedAt).toBeInstanceOf(Date);
    expect(status[1].appliedAt).toBeNull();
  });

  it('no corre si otro proceso tiene el candado', async () => {
    store.locked = true;
    const runner = new MigrationRunner(db, store, [
      fakeMigration('001', calls),
    ]);

    await expect(runner.up()).rejects.toThrow(/otra-maquina:123/);
    expect(calls).toEqual([]);
  });

  it('si falla al soltar el candado, conserva el error original de la migración', async () => {
    store.failRelease = true;
    const logs: string[] = [];
    const runner = new MigrationRunner(
      db,
      store,
      [fakeMigration('001', calls, true)],
      (m) => logs.push(m),
    );

    await expect(runner.up()).rejects.toThrow('falla 001');
    expect(logs.some((l) => l.includes('red caída'))).toBe(true);
  });

  it('status muestra migraciones aplicadas que ya no están en el código', async () => {
    store.applied.push({
      id: '999',
      description: 'de otra versión',
      appliedAt: new Date(),
    });
    const runner = new MigrationRunner(db, store, [
      fakeMigration('001', calls),
    ]);

    const status = await runner.status();
    expect(status.find((s) => s.id === '999')?.inRegistry).toBe(false);
  });

  it('down se niega si hay aplicadas que no están en el código', async () => {
    const m = fakeMigration('001', calls);
    await store.markApplied(m);
    store.applied.push({ id: '999', description: 'x', appliedAt: new Date() });
    const runner = new MigrationRunner(db, store, [m]);

    await expect(runner.down()).rejects.toThrow(/999/);
    expect(calls).toEqual([]);
  });

  it('rechaza un registro desordenado o con ids repetidos', () => {
    expect(
      () =>
        new MigrationRunner(db, store, [
          fakeMigration('002', calls),
          fakeMigration('001', calls),
        ]),
    ).toThrow(/ordenadas/);
    expect(
      () =>
        new MigrationRunner(db, store, [
          fakeMigration('001', calls),
          fakeMigration('001', calls),
        ]),
    ).toThrow(/repetidos/);
  });

  it('down rechaza pasos inválidos', async () => {
    const runner = new MigrationRunner(db, store, []);
    await expect(runner.down(0)).rejects.toThrow(/steps/);
  });
});
