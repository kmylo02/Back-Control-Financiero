import { findDiagnostic } from './registry';

describe('findDiagnostic', () => {
  it('encuentra los diagnósticos registrados', () => {
    expect(findDiagnostic('categories')).toBeDefined();
  });

  it.each([
    'constructor',
    '__proto__',
    'toString',
    'hasOwnProperty',
    undefined,
  ])('no resuelve nombres heredados del prototipo: %s', (name) => {
    expect(findDiagnostic(name)).toBeUndefined();
  });
});
