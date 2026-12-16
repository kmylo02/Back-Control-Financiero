/** Un correo listo para enviar (HTML y texto plano, para clientes que no muestran HTML). */
export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

/**
 * Puerto de envío de correo transaccional. Los servicios dependen de esta clase abstracta,
 * no del proveedor: el adaptador concreto (Resend, Brevo o solo registro) se elige con
 * MAIL_PROVIDER en MailModule.
 */
export abstract class MailSender {
  /** Lanza un error si el proveedor rechaza el envío; el llamador decide qué hacer. */
  abstract send(message: MailMessage): Promise<void>;
}

export const MAIL_PROVIDERS = ['log', 'resend', 'brevo'] as const;
export type MailProvider = (typeof MAIL_PROVIDERS)[number];
