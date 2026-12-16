import { Types } from 'mongoose';
import { analyzeBatches } from './categories.diagnostic';

/** Crea N ObjectId con el mismo prefijo de 9 bytes y contador consecutivo desde `start`. */
function batch(prefix: string, start: number, offsets: number[]) {
  return offsets.map(
    (o) =>
      new Types.ObjectId(prefix + (start + o).toString(16).padStart(6, '0')),
  );
}

describe('analyzeBatches', () => {
  const prefix = '65a1b2c3d4e5f6a7b8'; // 18 hex = 9 bytes

  it('un lote que cubre los 13 contadores es determinable', () => {
    const ids = batch(prefix, 100, [0, 3, 12]);
    const result = analyzeBatches(ids.map((id) => ({ id, userId: 'u1' })));
    expect(result).toMatchObject({
      batches: 1,
      fullyDeterminable: 1,
      ambiguous: 0,
    });
  });

  it('un lote con huecos en los extremos es ambiguo', () => {
    const ids = batch(prefix, 100, [2, 5]);
    const result = analyzeBatches(ids.map((id) => ({ id, userId: 'u1' })));
    expect(result).toMatchObject({ batches: 1, ambiguous: 1 });
  });

  it('separa lotes por usuario aunque compartan prefijo', () => {
    const ids = batch(prefix, 100, [0, 12]);
    const result = analyzeBatches([
      { id: ids[0], userId: 'u1' },
      { id: ids[1], userId: 'u2' },
    ]);
    expect(result.batches).toBe(2);
  });

  it('un rango mayor a 13 no viene de una sola siembra', () => {
    const ids = batch(prefix, 100, [0, 40]);
    const result = analyzeBatches(ids.map((id) => ({ id, userId: 'u1' })));
    expect(result.notFromSingleSeed).toBe(1);
  });
});
