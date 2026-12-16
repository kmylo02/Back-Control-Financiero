/**
 * Utilidades para decidir contra qué base se va a correr una migración sin imprimir nunca la
 * cadena de conexión (contiene usuario y contraseña).
 *
 * La URI se interpreta con el mismo parser que usa el driver de MongoDB, para que lo que aquí
 * se clasifica como "local" sea exactamente a donde el driver se va a conectar.
 */
import { ConnectionString } from 'mongodb-connection-string-url';

/**
 * Solo la propia máquina cuenta como local. Los nombres de servicio de Docker (`mongodb`,
 * `cf-mongodb`…) NO están aquí a propósito: docker-compose.yml también puede usarse para
 * desplegar en un servidor real, y ahí ese nombre apunta a la base de producción.
 *
 * Para tratar otros hosts como locales hay que nombrarlos de forma explícita en
 * MIGRATE_LOCAL_HOSTS (separados por coma). Un túnel o port-forward a localhost que llegue a
 * producción no se detecta aquí; para eso está el marcador de base de desarrollo (dev-marker.ts).
 */
const ALWAYS_LOCAL = ['localhost', '127.0.0.1', '[::1]'];

export interface MongoTarget {
  /** true si todos los hosts son locales. */
  isLocal: boolean;
  /** Nombre de la base, o '(por defecto)' si la URI no lo trae. */
  dbName: string;
  /**
   * true si conviene conectar con directConnection: host local sin replicaSet. Evita que el
   * driver descubra otros miembros de un replica set y termine escribiendo en uno remoto.
   */
  directConnection: boolean;
}

export function describeMongoTarget(
  uri: string,
  extraLocalHosts: string | undefined = process.env.MIGRATE_LOCAL_HOSTS,
): MongoTarget {
  let cs: ConnectionString;
  try {
    cs = new ConnectionString(uri.trim());
  } catch {
    // El mensaje del parser puede incluir partes de la URI: no se propaga.
    throw new Error(
      'MONGODB_URI no es una cadena de conexión de MongoDB válida',
    );
  }

  const localHosts = new Set([
    ...ALWAYS_LOCAL,
    ...(extraLocalHosts ?? '')
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
  ]);
  const hosts = cs.hosts.map((h) => stripPort(h).toLowerCase());
  const isLocal = !cs.isSRV && hosts.every((h) => localHosts.has(h));
  const dbName =
    decodeURIComponent(cs.pathname.replace(/^\//, '')) || '(por defecto)';

  return {
    isLocal,
    dbName,
    directConnection:
      isLocal && hosts.length === 1 && !cs.searchParams.has('replicaSet'),
  };
}

/** Quita credenciales de cualquier texto antes de mostrarlo (mensajes de error del driver). */
export function redactMongoCredentials(text: string, uri?: string): string {
  let out = text;
  if (uri) out = out.split(uri).join('<MONGODB_URI>');
  // Cualquier "//usuario:clave@", con o sin esquema delante.
  return out.replace(/\/\/[^@/\s]+@/g, '//***@');
}

function stripPort(host: string): string {
  if (host.startsWith('[')) return host.slice(0, host.indexOf(']') + 1);
  const idx = host.lastIndexOf(':');
  return idx === -1 ? host : host.slice(0, idx);
}
