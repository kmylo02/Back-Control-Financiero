import { describeMongoTarget, redactMongoCredentials } from './mongo-target';

describe('describeMongoTarget', () => {
  it.each([
    ['mongodb://localhost:27017/control', 'control'],
    ['mongodb://127.0.0.1/control', 'control'],
    ['mongodb://usuario:clave@[::1]:27017/control?authSource=admin', 'control'],
    ['mongodb://localhost:27017', '(por defecto)'],
  ])('%s es local', (uri, dbName) => {
    const target = describeMongoTarget(uri, undefined);
    expect(target.isLocal).toBe(true);
    expect(target.dbName).toBe(dbName);
  });

  it.each([
    'mongodb+srv://usuario:clave@cluster0.abcde.mongodb.net/control',
    'mongodb://usuario:clave@mongo.railway.internal:27017/control',
    'mongodb://localhost:27017,otra-maquina:27017/control',
    'mongodb://localhost.atacante.com:27017/control',
    'mongodb://localhost@remoto.com/control', // "localhost" es el usuario, no el host
    'mongodb://127.0.0.2/control',
    // Nombre de servicio de docker-compose: puede ser producción en un servidor propio
    'mongodb://usuario:clave@mongodb:27017/control',
  ])('%s es remota', (uri) => {
    expect(describeMongoTarget(uri, undefined).isLocal).toBe(false);
  });

  it('MIGRATE_LOCAL_HOSTS habilita hosts adicionales de forma explícita', () => {
    const uri = 'mongodb://cf-mongodb-dev:27017/control';
    expect(describeMongoTarget(uri, undefined).isLocal).toBe(false);
    expect(describeMongoTarget(uri, 'cf-mongodb-dev, otra').isLocal).toBe(true);
  });

  it('usa directConnection solo en un host local sin replicaSet', () => {
    expect(
      describeMongoTarget('mongodb://localhost/db', undefined).directConnection,
    ).toBe(true);
    expect(
      describeMongoTarget('mongodb://localhost/db?replicaSet=rs0', undefined)
        .directConnection,
    ).toBe(false);
    expect(
      describeMongoTarget('mongodb://remoto.com/db', undefined)
        .directConnection,
    ).toBe(false);
  });

  it.each([
    'postgres://x',
    // Contraseña con "/" sin codificar: el driver la rechaza, aquí también
    'mongodb://localhost:x/y@remoto.com/db',
  ])('rechaza %s sin incluir la URI en el error', (uri) => {
    expect(() => describeMongoTarget(uri, undefined)).toThrow(
      'MONGODB_URI no es una cadena de conexión de MongoDB válida',
    );
  });
});

describe('redactMongoCredentials', () => {
  it('oculta usuario y contraseña en un mensaje de error', () => {
    const msg = 'falló mongodb+srv://admin:S3cr3t0@cluster0.x.mongodb.net/db';
    const out = redactMongoCredentials(msg);
    expect(out).not.toContain('S3cr3t0');
    expect(out).not.toContain('admin');
    expect(out).toContain('mongodb+srv://***@cluster0');
  });

  it('oculta credenciales aunque falte el esquema', () => {
    const out = redactMongoCredentials('host //admin:S3cr3t0@h:27017');
    expect(out).toBe('host //***@h:27017');
  });

  it('reemplaza la URI completa si aparece tal cual', () => {
    const uri = 'mongodb://u:p@h:1/db';
    expect(redactMongoCredentials(`error en ${uri}`, uri)).toBe(
      'error en <MONGODB_URI>',
    );
  });
});
