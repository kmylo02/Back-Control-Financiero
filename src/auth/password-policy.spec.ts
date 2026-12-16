import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { RegisterDto } from './dto/register.dto';

const make = (over: Record<string, unknown>) =>
  plainToInstance(RegisterDto, {
    name: 'Ana',
    email: ' Ana@Example.COM ',
    password: 'clave-segura-1',
    ...over,
  });

describe('RegisterDto (contraseña y correo)', () => {
  it('acepta 8 caracteres y normaliza el correo', async () => {
    const dto = make({ password: '12345678' });
    expect(await validate(dto)).toHaveLength(0);
    expect(dto.email).toBe('ana@example.com');
  });

  it('rechaza 7 caracteres con un mensaje claro', async () => {
    const [error] = await validate(make({ password: '1234567' }));
    expect(Object.values(error.constraints ?? {})).toContain(
      'La contraseña debe tener al menos 8 caracteres',
    );
  });

  it('cuenta bytes, no caracteres: 37 tildes (74 bytes) no caben en bcrypt', async () => {
    expect(await validate(make({ password: 'é'.repeat(36) }))).toHaveLength(0);
    expect(await validate(make({ password: 'é'.repeat(37) }))).not.toHaveLength(
      0,
    );
  });

  it('acceptTerms: ausente vale (apps viejas), true vale, false no', async () => {
    expect(await validate(make({}))).toHaveLength(0);
    expect(await validate(make({ acceptTerms: true }))).toHaveLength(0);
    expect(await validate(make({ acceptTerms: false }))).not.toHaveLength(0);
    expect(await validate(make({ acceptTerms: 'true' }))).not.toHaveLength(0);
  });
});
