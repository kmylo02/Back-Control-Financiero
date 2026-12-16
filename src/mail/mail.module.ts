import { Global, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  BrevoMailSender,
  LogMailSender,
  ResendMailSender,
} from './mail.adapters';
import { MailProvider, MailSender } from './mail.port';

/**
 * Elige el adaptador de correo según MAIL_PROVIDER (validado en env.validation):
 * - `log` (por defecto): no envía; útil en desarrollo y tests.
 * - `resend` / `brevo`: API HTTP con MAIL_API_KEY y remitente MAIL_FROM.
 */
@Global()
@Module({
  providers: [
    {
      provide: MailSender,
      inject: [ConfigService],
      useFactory: (config: ConfigService): MailSender => {
        const provider = config.get<MailProvider>('MAIL_PROVIDER', 'log');
        const production = config.get<string>('NODE_ENV') === 'production';
        if (provider === 'log') {
          if (production) {
            new Logger('Mail').warn(
              'MAIL_PROVIDER=log: los correos (recuperación de contraseña) NO se envían. ' +
                'Configura resend o brevo.',
            );
          }
          // El contenido (con el enlace de recuperación) solo se escribe en desarrollo/test
          // o con MAIL_LOG_CONTENT=true: si falta NODE_ENV, por defecto no se imprime.
          const nodeEnv = config.get<string>('NODE_ENV');
          const showContent =
            nodeEnv === 'development' ||
            nodeEnv === 'test' ||
            config.get<string>('MAIL_LOG_CONTENT') === 'true';
          return new LogMailSender(showContent);
        }
        const settings = {
          apiKey: config.getOrThrow<string>('MAIL_API_KEY'),
          from: config.getOrThrow<string>('MAIL_FROM'),
        };
        return provider === 'resend'
          ? new ResendMailSender(settings)
          : new BrevoMailSender(settings);
      },
    },
  ],
  exports: [MailSender],
})
export class MailModule {}
