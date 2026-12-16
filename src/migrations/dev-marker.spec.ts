import { checkPolicy, type PolicyInput } from './dev-marker';

const base: PolicyInput = {
  command: 'up',
  isLocal: true,
  dbName: 'control',
  allowRemote: false,
  confirmDb: undefined,
};

describe('checkPolicy', () => {
  describe('base remota', () => {
    const remote = { ...base, isLocal: false };

    it('sin --allow-remote no corre nada, ni siquiera status', () => {
      expect(checkPolicy({ ...remote, command: 'status' }).ok).toBe(false);
      expect(checkPolicy(remote).ok).toBe(false);
    });

    it('con --allow-remote permite lectura', () => {
      expect(
        checkPolicy({ ...remote, command: 'diagnose', allowRemote: true }).ok,
      ).toBe(true);
    });

    it('para escribir exige además confirmar el nombre exacto de la base', () => {
      expect(checkPolicy({ ...remote, allowRemote: true }).ok).toBe(false);
      expect(
        checkPolicy({ ...remote, allowRemote: true, confirmDb: 'otra' }).ok,
      ).toBe(false);
      expect(
        checkPolicy({ ...remote, allowRemote: true, confirmDb: 'control' }).ok,
      ).toBe(true);
    });

    it('mark-dev nunca se permite en una base remota', () => {
      expect(
        checkPolicy({
          ...remote,
          command: 'mark-dev',
          allowRemote: true,
          confirmDb: 'control',
        }).ok,
      ).toBe(false);
    });
  });

  describe('base local', () => {
    it('antes de conectar deja pasar (el marcador se verifica después)', () => {
      expect(checkPolicy(base).ok).toBe(true);
    });

    it('sin marcador de desarrollo no permite up/down (posible túnel a producción)', () => {
      const result = checkPolicy({ ...base, hasDevMarker: false });
      expect(result.ok).toBe(false);
      expect(
        checkPolicy({ ...base, command: 'down', hasDevMarker: false }).ok,
      ).toBe(false);
    });

    it('sin marcador sí permite lectura', () => {
      expect(
        checkPolicy({ ...base, command: 'status', hasDevMarker: false }).ok,
      ).toBe(true);
    });

    it('con marcador permite escribir', () => {
      expect(checkPolicy({ ...base, hasDevMarker: true }).ok).toBe(true);
    });
  });
});
