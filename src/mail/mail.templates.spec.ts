import {
  RESET_LINK_MINUTES,
  escapeHtml,
  passwordChangedMail,
  resetPasswordMail,
} from './mail.templates';

describe('plantillas de correo', () => {
  const link = 'https://app.example/auth/reset-password?token=abc';

  it('el correo de recuperación trae el enlace, el plazo y versión de texto', () => {
    const mail = resetPasswordMail('ana@example.com', 'Ana', link);
    expect(mail.to).toBe('ana@example.com');
    expect(mail.html).toContain(link);
    expect(mail.text).toContain(link);
    expect(mail.text).toContain(`${RESET_LINK_MINUTES} minutos`);
  });

  it('escapa el nombre: un nombre malicioso no inyecta HTML', () => {
    const mail = resetPasswordMail(
      'ana@example.com',
      '<img src=x onerror=alert(1)>',
      link,
    );
    expect(mail.html).not.toContain('<img');
    expect(mail.html).toContain('&lt;img');
  });

  it('el aviso de cambio explica que se cerraron las sesiones', () => {
    const mail = passwordChangedMail(
      'a@b.co',
      'Ana',
      'https://app.example/auth/login',
    );
    expect(mail.subject).toBe('Tu contraseña cambió');
    expect(mail.text).toContain('sesiones');
  });

  it('escapeHtml cubre & < > " \'', () => {
    expect(escapeHtml(`<a href="x">&'</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;',
    );
  });
});
