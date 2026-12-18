import { Logger } from '@nestjs/common';
import { MailMessage, MailSender } from './mail.port';

/** Tiempo máximo para que responda la API del proveedor. */
const SEND_TIMEOUT_MS = 10_000;

/**
 * No envía nada: deja constancia en el log. Para desarrollo y tests.
 * Solo en desarrollo/test (o con MAIL_LOG_CONTENT=true) también escribe el texto del correo (con el enlace de recuperación)
 * para poder probar el flujo sin proveedor; en producción solo el asunto, nunca el enlace
 * ni el destinatario.
 */
export class LogMailSender extends MailSender {
  private readonly logger = new Logger('Mail');
  readonly sent: MailMessage[] = [];

  constructor(private readonly showContent: boolean) {
    super();
  }

  send(message: MailMessage): Promise<void> {
    if (this.showContent) {
      this.sent.push(message);
      this.logger.log(
        `[sin envío] Para: ${message.to} · ${message.subject}\n${message.text}`,
      );
    } else {
      this.logger.warn(
        `[sin envío] MAIL_PROVIDER=log sin contenido: no se envió "${message.subject}"`,
      );
    }
    return Promise.resolve();
  }
}

interface HttpMailConfig {
  apiKey: string;
  /** Remitente, p. ej. "Control Financiero <no-responder@dominio>". */
  from: string;
}

/** Resend (https://resend.com) por su API HTTP: no usa SMTP, que Railway bloquea. */
export class ResendMailSender extends MailSender {
  constructor(private readonly config: HttpMailConfig) {
    super();
  }

  async send(message: MailMessage): Promise<void> {
    await postJson(
      'https://api.resend.com/emails',
      { Authorization: `Bearer ${this.config.apiKey}` },
      {
        from: this.config.from,
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
      },
    );
  }
}

/** Brevo (https://brevo.com) por su API HTTP. */
export class BrevoMailSender extends MailSender {
  constructor(private readonly config: HttpMailConfig) {
    super();
  }

  async send(message: MailMessage): Promise<void> {
    const { name, email } = parseFrom(this.config.from);
    await postJson(
      'https://api.brevo.com/v3/smtp/email',
      { 'api-key': this.config.apiKey },
      {
        sender: name ? { name, email } : { email },
        to: [{ email: message.to }],
        subject: message.subject,
        htmlContent: message.html,
        textContent: message.text,
      },
    );
  }
}

/** "Nombre <correo>" o solo "correo". */
export function parseFrom(from: string): { name?: string; email: string } {
  const match = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(from);
  return match
    ? { name: match[1] || undefined, email: match[2] }
    : { email: from.trim() };
}

async function postJson(
  url: string,
  headers: Record<string, string>,
  body: unknown,
): Promise<void> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  });
  if (!res.ok) {
    // Solo el estado: el cuerpo de error del proveedor puede repetir el destinatario.
    throw new Error(`El proveedor de correo respondió ${res.status}`);
  }
}
