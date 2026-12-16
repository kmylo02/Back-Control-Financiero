import { validateEnv } from './env.validation';

const validSecret = 'x'.repeat(32);

describe('validateEnv', () => {
  it('acepta una configuración completa', () => {
    const config = {
      MONGODB_URI: 'mongodb://localhost/db',
      JWT_SECRET: validSecret,
    };
    expect(validateEnv(config)).toBe(config);
  });

  it.each([
    [{ JWT_SECRET: validSecret }, 'falta MONGODB_URI'],
    [{ MONGODB_URI: 'mongodb://localhost/db' }, 'falta JWT_SECRET'],
    [
      { MONGODB_URI: 'mongodb://localhost/db', JWT_SECRET: '' },
      'falta JWT_SECRET',
    ],
    [
      { MONGODB_URI: 'mongodb://localhost/db', JWT_SECRET: 'corto' },
      'al menos 32 caracteres',
    ],
  ])('rechaza %o', (config, message) => {
    expect(() => validateEnv(config)).toThrow(message);
  });

  it('nunca incluye el valor del secreto en el error', () => {
    let message = '';
    try {
      validateEnv({ MONGODB_URI: 'mongodb://x', JWT_SECRET: 'secreto-corto' });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('JWT_SECRET');
    expect(message).not.toContain('secreto-corto');
  });
});
