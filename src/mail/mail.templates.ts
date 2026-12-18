import { MailMessage } from './mail.port';

/** Minutos que dura un enlace de recuperación (también se dice en el correo). */
export const RESET_LINK_MINUTES = 30;

const BRAND = 'Control Financiero';

/** Escapa texto para insertarlo en HTML (el nombre lo escribe el usuario). */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function layout(title: string, body: string): string {
  // Estilos en línea: muchos clientes de correo ignoran <style>.
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${escapeHtml(title)}</title></head>
<body style="margin:0;background:#eef0ea;font-family:Arial,Helvetica,sans-serif;color:#10201b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:18px;padding:32px">
<tr><td>
<p style="margin:0 0 24px;font-weight:bold;font-size:16px">${BRAND}</p>
${body}
<p style="margin:32px 0 0;font-size:12px;color:#5b6b64">Este correo se envió automáticamente; no respondas a esta dirección.</p>
</td></tr></table></td></tr></table></body></html>`;
}

export function resetPasswordMail(
  to: string,
  name: string,
  link: string,
): MailMessage {
  const subject = 'Restablece tu contraseña';
  const html = layout(
    subject,
    `<h1 style="margin:0 0 12px;font-size:22px">Hola, ${escapeHtml(name)}</h1>
<p style="margin:0 0 20px;line-height:1.5">Recibimos una solicitud para restablecer la contraseña de tu cuenta. El enlace sirve una sola vez y vence en ${RESET_LINK_MINUTES} minutos.</p>
<p style="margin:0 0 24px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#10201b;color:#ffffff;text-decoration:none;padding:14px 22px;border-radius:12px;font-weight:bold">Crear contraseña nueva</a></p>
<p style="margin:0 0 8px;font-size:13px;color:#5b6b64">Si el botón no funciona, copia este enlace en tu navegador:</p>
<p style="margin:0 0 20px;font-size:13px;word-break:break-all"><a href="${escapeHtml(link)}" style="color:#0b7a4b">${escapeHtml(link)}</a></p>
<p style="margin:0;line-height:1.5">Si no fuiste tú, ignora este correo: tu contraseña no cambia.</p>`,
  );
  const text =
    `Hola, ${name}\n\n` +
    `Recibimos una solicitud para restablecer la contraseña de tu cuenta de ${BRAND}.\n` +
    `Abre este enlace para crear una nueva (sirve una sola vez y vence en ${RESET_LINK_MINUTES} minutos):\n\n` +
    `${link}\n\n` +
    `Si no fuiste tú, ignora este correo: tu contraseña no cambia.`;
  return { to, subject, html, text };
}

export function passwordChangedMail(
  to: string,
  name: string,
  loginUrl: string,
): MailMessage {
  const subject = 'Tu contraseña cambió';
  const html = layout(
    subject,
    `<h1 style="margin:0 0 12px;font-size:22px">Hola, ${escapeHtml(name)}</h1>
<p style="margin:0 0 16px;line-height:1.5">La contraseña de tu cuenta se cambió. Por seguridad cerramos las sesiones abiertas en todos tus dispositivos y desactivamos el acceso con huella.</p>
<p style="margin:0 0 24px"><a href="${escapeHtml(loginUrl)}" style="color:#0b7a4b;font-weight:bold">Iniciar sesión</a></p>
<p style="margin:0;line-height:1.5"><strong>¿No fuiste tú?</strong> Restablece tu contraseña de inmediato desde "¿La olvidaste?" en la pantalla de inicio de sesión.</p>`,
  );
  const text =
    `Hola, ${name}\n\n` +
    `La contraseña de tu cuenta de ${BRAND} se cambió. Por seguridad cerramos las sesiones ` +
    `abiertas en todos tus dispositivos y desactivamos el acceso con huella.\n\n` +
    `Iniciar sesión: ${loginUrl}\n\n` +
    `¿No fuiste tú? Restablece tu contraseña de inmediato desde "¿La olvidaste?" en la pantalla de inicio de sesión.`;
  return { to, subject, html, text };
}

/** Copia por correo de una notificación (solo si la persona activó "copia por correo"). */
export function notificationCopyMail(
  to: string,
  name: string,
  title: string,
  message: string,
  link: string | null,
): MailMessage {
  const html = layout(
    title,
    `<h1 style="margin:0 0 12px;font-size:22px">${escapeHtml(title)}</h1>
<p style="margin:0 0 16px;line-height:1.5">Hola, ${escapeHtml(name)}. ${escapeHtml(message)}</p>
${link ? `<p style="margin:0 0 24px"><a href="${escapeHtml(link)}" style="color:#0b7a4b;font-weight:bold">Abrir en ${BRAND}</a></p>` : ''}
<p style="margin:0;font-size:13px;color:#5b6b64">Recibes esta copia porque la activaste en Notificaciones &rarr; Preferencias.</p>`,
  );
  const text =
    `Hola, ${name}\n\n${title}\n${message}\n` +
    (link ? `\nAbrir: ${link}\n` : '') +
    `\nRecibes esta copia porque la activaste en Notificaciones > Preferencias.`;
  return { to, subject: title.replace(/[\r\n]+/g, ' '), html, text };
}
