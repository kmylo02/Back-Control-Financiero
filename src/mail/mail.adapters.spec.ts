import { BrevoMailSender, ResendMailSender, parseFrom } from './mail.adapters';

const message = {
  to: 'ana@example.com',
  subject: 'Asunto',
  html: '<p>hola</p>',
  text: 'hola',
};
const settings = {
  apiKey: 'clave-de-prueba',
  from: 'Control Financiero <no-responder@example.com>',
};

describe('adaptadores de correo', () => {
  let fetchSpy: jest.SpiedFunction<typeof fetch>;
  afterEach(() => fetchSpy?.mockRestore());

  const mockFetch = (status: number) => {
    fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('{}', { status }));
  };
  const lastCall = () => {
    const [url, init] = fetchSpy.mock.calls[0];
    return {
      url: url as string,
      init: init as RequestInit & { headers: Record<string, string> },
      body: JSON.parse((init as RequestInit).body as string) as Record<
        string,
        unknown
      >,
    };
  };

  it('Resend: POST con Bearer y el cuerpo esperado', async () => {
    mockFetch(200);
    await new ResendMailSender(settings).send(message);
    const { url, init, body } = lastCall();
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.headers.Authorization).toBe('Bearer clave-de-prueba');
    expect(body).toMatchObject({
      from: settings.from,
      to: ['ana@example.com'],
      subject: 'Asunto',
      html: '<p>hola</p>',
      text: 'hola',
    });
  });

  it('Brevo: POST con api-key y remitente separado en nombre y correo', async () => {
    mockFetch(201);
    await new BrevoMailSender(settings).send(message);
    const { url, init, body } = lastCall();
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(init.headers['api-key']).toBe('clave-de-prueba');
    expect(body).toMatchObject({
      sender: { name: 'Control Financiero', email: 'no-responder@example.com' },
      to: [{ email: 'ana@example.com' }],
      htmlContent: '<p>hola</p>',
      textContent: 'hola',
    });
  });

  it('un error del proveedor lanza solo el estado, sin la clave ni el destinatario', async () => {
    mockFetch(422);
    const error = await new ResendMailSender(settings)
      .send(message)
      .catch((e: Error) => e);
    expect((error as Error).message).toBe(
      'El proveedor de correo respondió 422',
    );
    expect((error as Error).message).not.toContain('ana@example.com');
  });

  it.each([
    ['Nombre <a@b.co>', { name: 'Nombre', email: 'a@b.co' }],
    ['  a@b.co ', { email: 'a@b.co' }],
    ['<a@b.co>', { name: undefined, email: 'a@b.co' }],
  ])('parseFrom(%j)', (input, expected) => {
    expect(parseFrom(input)).toEqual(expected);
  });
});
