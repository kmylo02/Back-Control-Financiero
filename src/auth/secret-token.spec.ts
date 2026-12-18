import {
  hashSecretToken,
  isSecretTokenFormat,
  newSecretToken,
} from './secret-token';

describe('secret-token', () => {
  it('genera 32 bytes aleatorios en base64url y su hash SHA-256', () => {
    const { token, hash } = newSecretToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hashSecretToken(token)).toBe(hash);
    expect(hash).not.toContain(token);
  });

  it('no repite tokens', () => {
    const tokens = new Set(
      Array.from({ length: 200 }, () => newSecretToken().token),
    );
    expect(tokens.size).toBe(200);
  });

  it.each([
    undefined,
    null,
    42,
    {},
    '',
    'corto',
    'a'.repeat(44),
    '$'.repeat(43),
  ])('descarta %p', (value) => {
    expect(isSecretTokenFormat(value)).toBe(false);
  });
});
