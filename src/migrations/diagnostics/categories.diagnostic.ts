import type { Db } from '../migration';
import type { mongo } from 'mongoose';

/**
 * Diagnóstico de solo lectura del estado de las categorías. Devuelve conteos, nunca nombres,
 * correos ni montos.
 *
 * Mide el daño de la siembra anterior (borraba y recreaba las categorías base con `_id`
 * nuevos) y lo que hay que limpiar antes de exigir nombres únicos (Fase 3):
 * - usuarios según cuántas categorías base tienen (0, completas, incompletas, duplicadas);
 * - nombres repetidos por usuario sin distinguir mayúsculas;
 * - referencias huérfanas: movimientos, recurrentes, agenda y presupuestos que apuntan a una
 *   categoría que ya no existe;
 * - lotes de huérfanas: los `_id` creados en un mismo insertMany comparten los primeros 9 bytes
 *   y tienen contador consecutivo, en el orden de DEFAULT_CATEGORIES. Si un lote está completo
 *   se puede saber a qué categoría base correspondía cada `_id` borrado.
 */

const DEFAULTS_PER_USER = 13;

const REFERENCING = [
  { collection: 'expenses', kind: 'expense' },
  { collection: 'incomes', kind: 'income' },
  { collection: 'recurrings', kind: 'recurring' },
  { collection: 'billitems', kind: 'billItem' },
] as const;

type ObjectId = mongo.ObjectId;

interface OrphanRow {
  _id: ObjectId; // categoryId huérfano
  userId: ObjectId;
  docs: number;
}

export interface CategoriesDiagnostic {
  users: number;
  defaultCategories: {
    expectedPerUser: number;
    usersWithNone: number;
    usersComplete: number;
    usersIncomplete: number;
    usersWithDuplicates: number;
    /** Usuarios borrados que todavía tienen categorías base. */
    deletedUsersWithDefaults: number;
  };
  duplicateNames: {
    groups: number;
    usersAffected: number;
    groupsInvolvingDefaults: number;
  };
  orphanReferences: Record<
    string,
    { documents: number; distinctCategoryIds: number; usersAffected: number }
  >;
  orphanBatches: {
    batches: number;
    distinctOrphanIds: number;
    /** El lote cubre los 13 contadores: el mapeo a la categoría base es exacto. */
    fullyDeterminable: number;
    /** Hay huecos: el mapeo necesita otra señal (p. ej. ingreso vs. gasto). */
    ambiguous: number;
    /** El lote abarca más de 13 contadores: no viene de una sola siembra. */
    notFromSingleSeed: number;
  };
}

export async function diagnoseCategories(
  db: Db,
): Promise<CategoriesDiagnostic> {
  const users = await db.collection('users').countDocuments();

  // 1. Categorías base por usuario (solo usuarios que existen)
  const defaultsByOwner = await db
    .collection('categories')
    .aggregate<{ _id: ObjectId; n: number; ownerExists: boolean }>([
      { $match: { isDefault: true } },
      { $group: { _id: '$userId', n: { $sum: 1 } } },
      {
        $lookup: {
          from: 'users',
          localField: '_id',
          foreignField: '_id',
          as: 'owner',
        },
      },
      {
        $project: { n: 1, ownerExists: { $gt: [{ $size: '$owner' }, 0] } },
      },
    ])
    .toArray();
  const defaultsPerUser = defaultsByOwner.filter((u) => u.ownerExists);
  const ownersMissing = defaultsByOwner.length - defaultsPerUser.length;
  const usersComplete = defaultsPerUser.filter(
    (u) => u.n === DEFAULTS_PER_USER,
  ).length;
  const usersIncomplete = defaultsPerUser.filter(
    (u) => u.n < DEFAULTS_PER_USER,
  ).length;
  const usersWithDuplicates = defaultsPerUser.filter(
    (u) => u.n > DEFAULTS_PER_USER,
  ).length;

  // 2. Nombres repetidos por usuario (sin distinguir mayúsculas ni espacios en los extremos)
  const duplicateGroups = await db
    .collection('categories')
    .aggregate<{ _id: { userId: ObjectId }; n: number; defaults: number }>([
      {
        $group: {
          _id: {
            userId: '$userId',
            name: { $toLower: { $trim: { input: '$name' } } },
          },
          n: { $sum: 1 },
          defaults: { $sum: { $cond: ['$isDefault', 1, 0] } },
        },
      },
      { $match: { n: { $gt: 1 } } },
    ])
    .toArray();

  // 3. Referencias huérfanas
  const orphanReferences: CategoriesDiagnostic['orphanReferences'] = {};
  const orphanIds = new Map<
    string,
    { id: ObjectId; userId: string; kinds: Set<string> }
  >();

  for (const ref of REFERENCING) {
    const rows = await db
      .collection(ref.collection)
      .aggregate<OrphanRow>([
        { $match: { categoryId: { $type: 'objectId' } } },
        {
          $lookup: {
            from: 'categories',
            localField: 'categoryId',
            foreignField: '_id',
            as: 'cat',
          },
        },
        { $match: { cat: { $size: 0 } } },
        {
          $group: {
            _id: '$categoryId',
            userId: { $first: '$userId' },
            docs: { $sum: 1 },
          },
        },
      ])
      .toArray();
    collectOrphans(rows, ref.kind, orphanReferences, orphanIds);
  }

  const budgetRows = await db
    .collection('budgets')
    .aggregate<OrphanRow>([
      { $unwind: '$categoryLimits' },
      { $match: { 'categoryLimits.categoryId': { $type: 'objectId' } } },
      {
        $lookup: {
          from: 'categories',
          localField: 'categoryLimits.categoryId',
          foreignField: '_id',
          as: 'cat',
        },
      },
      { $match: { cat: { $size: 0 } } },
      {
        $group: {
          _id: '$categoryLimits.categoryId',
          userId: { $first: '$userId' },
          docs: { $sum: 1 },
        },
      },
    ])
    .toArray();
  collectOrphans(budgetRows, 'budgetLimit', orphanReferences, orphanIds);

  return {
    users,
    defaultCategories: {
      expectedPerUser: DEFAULTS_PER_USER,
      usersWithNone: users - defaultsPerUser.length,
      usersComplete,
      usersIncomplete,
      usersWithDuplicates,
      deletedUsersWithDefaults: ownersMissing,
    },
    duplicateNames: {
      groups: duplicateGroups.length,
      usersAffected: new Set(duplicateGroups.map((g) => String(g._id.userId)))
        .size,
      groupsInvolvingDefaults: duplicateGroups.filter((g) => g.defaults > 0)
        .length,
    },
    orphanReferences,
    orphanBatches: analyzeBatches([...orphanIds.values()]),
  };
}

function collectOrphans(
  rows: OrphanRow[],
  kind: string,
  summary: CategoriesDiagnostic['orphanReferences'],
  all: Map<string, { id: ObjectId; userId: string; kinds: Set<string> }>,
): void {
  summary[kind] = {
    documents: rows.reduce((acc, r) => acc + r.docs, 0),
    distinctCategoryIds: rows.length,
    usersAffected: new Set(rows.map((r) => String(r.userId))).size,
  };
  for (const r of rows) {
    const key = r._id.toHexString();
    const entry = all.get(key) ?? {
      id: r._id,
      userId: String(r.userId),
      kinds: new Set(),
    };
    entry.kinds.add(kind);
    all.set(key, entry);
  }
}

/** Agrupa los `_id` huérfanos por usuario + prefijo (timestamp y valor aleatorio del ObjectId). */
export function analyzeBatches(
  orphans: { id: ObjectId; userId: string }[],
): CategoriesDiagnostic['orphanBatches'] {
  const batches = new Map<string, number[]>();
  for (const o of orphans) {
    const hex = o.id.toHexString();
    const key = `${o.userId}:${hex.slice(0, 18)}`; // 9 bytes = 18 caracteres hex
    const counter = parseInt(hex.slice(18), 16);
    batches.set(key, [...(batches.get(key) ?? []), counter]);
  }

  let fullyDeterminable = 0;
  let ambiguous = 0;
  let notFromSingleSeed = 0;
  for (const counters of batches.values()) {
    const span = Math.max(...counters) - Math.min(...counters);
    if (span > DEFAULTS_PER_USER - 1) notFromSingleSeed++;
    else if (span === DEFAULTS_PER_USER - 1) fullyDeterminable++;
    else ambiguous++;
  }

  return {
    batches: batches.size,
    distinctOrphanIds: orphans.length,
    fullyDeterminable,
    ambiguous,
    notFromSingleSeed,
  };
}
