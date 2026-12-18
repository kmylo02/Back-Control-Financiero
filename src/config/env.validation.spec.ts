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

describe('validateEnv: variables del acceso (Fase 2)', () => {
  const base = {
    MONGODB_URI: 'mongodb://localhost/db',
    JWT_SECRET: validSecret,
  };

  it('en desarrollo no exige nada más', () => {
    expect(() => validateEnv(base)).not.toThrow();
  });

  it('en producción exige APP_URL y CORS_ORIGINS', () => {
    expect(() => validateEnv({ ...base, NODE_ENV: 'production' })).toThrow(
      'falta APP_URL; falta CORS_ORIGINS',
    );
  });

  it('en producción APP_URL debe ser https y sin barra final', () => {
    const prod = {
      ...base,
      NODE_ENV: 'production',
      CORS_ORIGINS: 'https://app.example',
    };
    expect(() =>
      validateEnv({ ...prod, APP_URL: 'http://app.example' }),
    ).toThrow('https://');
    expect(() =>
      validateEnv({ ...prod, APP_URL: 'https://app.example/' }),
    ).toThrow('sin barra final');
    expect(() =>
      validateEnv({ ...prod, APP_URL: 'https://app.example' }),
    ).not.toThrow();
  });

  it('MAIL_PROVIDER válido; resend y brevo exigen clave y remitente', () => {
    expect(() => validateEnv({ ...base, MAIL_PROVIDER: 'otro' })).toThrow(
      'MAIL_PROVIDER',
    );
    expect(() => validateEnv({ ...base, MAIL_PROVIDER: 'resend' })).toThrow(
      'falta MAIL_API_KEY (MAIL_PROVIDER=resend); falta MAIL_FROM',
    );
    expect(() =>
      validateEnv({
        ...base,
        MAIL_PROVIDER: 'brevo',
        MAIL_API_KEY: 'k',
        MAIL_FROM: 'a@b.co',
      }),
    ).not.toThrow();
  });

  it('TRUST_PROXY debe ser un número', () => {
    expect(() => validateEnv({ ...base, TRUST_PROXY: 'si' })).toThrow(
      'TRUST_PROXY',
    );
  });

  it('el error nunca incluye la clave del proveedor', () => {
    let message = '';
    try {
      validateEnv({
        ...base,
        MAIL_PROVIDER: 'resend',
        MAIL_API_KEY: 're_secreta',
      });
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain('MAIL_FROM');
    expect(message).not.toContain('re_secreta');
  });
});
