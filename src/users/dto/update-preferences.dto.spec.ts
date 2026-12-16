import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdatePreferencesDto } from './update-preferences.dto';

async function errorsFor(body: object): Promise<string[]> {
  const errors = await validate(plainToInstance(UpdatePreferencesDto, body));
  return errors.map((e) => e.property);
}

describe('UpdatePreferencesDto', () => {
  it.each(['light', 'dark', 'system'])('acepta el tema "%s"', async (t) => {
    expect(await errorsFor({ themePreference: t })).toEqual([]);
  });

  it('acepta un cuerpo vacío (no cambia nada)', async () => {
    expect(await errorsFor({})).toEqual([]);
  });

  it.each(['oscuro', 'DARK', '', 1, null])(
    'rechaza el valor %p',
    async (value) => {
      expect(await errorsFor({ themePreference: value })).toEqual([
        'themePreference',
      ]);
    },
  );
});
