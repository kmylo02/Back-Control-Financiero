import type { Migration } from '../migration';

/**
 * Fase 3: las categorías se inactivan, no se borran (§5.3).
 *
 * up: agrega `isActive: true` e `inactivatedAt: null` a las categorías que no los tienen.
 * No cambia nada más. El código anterior ignora estos campos, así que es retrocompatible.
 * down: quita los campos solo de las categorías que siguen activas; las que alguien inactivó
 * conservan su marca (el código anterior la ignora) para no perder esa decisión.
 */
export const categoriesIsActive: Migration = {
  id: '20261217-0900-categories-is-active',
  description: 'Categorías: agrega isActive (true) e inactivatedAt (null)',
  async up(db) {
    await db
      .collection('categories')
      .updateMany({ isActive: { $exists: false } }, [
        { $set: { isActive: true, inactivatedAt: null } },
      ]);
  },
  async down(db) {
    await db
      .collection('categories')
      .updateMany(
        { isActive: true },
        { $unset: { isActive: '', inactivatedAt: '' } },
      );
  },
};
