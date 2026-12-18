/**
 * Versiones vigentes de los textos legales (/legal/terminos y /legal/privacidad).
 *
 * Al publicar un texto nuevo: cambiar aquí la versión y en LEGAL_VERSIONS de la web (que se
 * sincroniza al móvil). Quien haya aceptado una versión anterior verá la pantalla de
 * aceptación al iniciar sesión.
 *
 * TODO(legal): el texto actual es un borrador con [CORCHETES]; tras la revisión legal,
 * publicar la versión definitiva con fecha nueva.
 */
export const CURRENT_TERMS_VERSION = '2026-12-16-borrador';
export const CURRENT_PRIVACY_VERSION = '2026-12-16-borrador';

export function hasAcceptedCurrentTerms(user: {
  termsVersion?: string;
  privacyVersion?: string;
}): boolean {
  return (
    user.termsVersion === CURRENT_TERMS_VERSION &&
    user.privacyVersion === CURRENT_PRIVACY_VERSION
  );
}
