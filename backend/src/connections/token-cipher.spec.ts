import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { TokenCipher } from './token-cipher.js';

const keyOf = (bytes: Buffer) => bytes.toString('base64');
const cipher = (key = randomBytes(32)) =>
  new TokenCipher(new ConfigService({ ENCRYPTION_KEY: keyOf(key) }));

describe('TokenCipher', () => {
  afterEach(() => vi.unstubAllEnvs());

  const owner = 'user-1:github';

  it('round-trips a token', () => {
    const c = cipher();
    expect(c.decrypt(c.encrypt('ghp_secret', owner), owner)).toBe('ghp_secret');
  });

  it('never stores the plaintext and never repeats a ciphertext', () => {
    const c = cipher();
    const [one, two] = [
      c.encrypt('ghp_secret', owner),
      c.encrypt('ghp_secret', owner),
    ];
    expect(one).not.toBe(two);
    expect(Buffer.from(one, 'base64').toString('latin1')).not.toContain(
      'ghp_secret',
    );
  });

  it('detects one altered byte, wherever it is', () => {
    const c = cipher();
    const raw = Buffer.from(c.encrypt('ghp_secret', owner), 'base64');
    // iv, authentication tag and ciphertext
    for (const index of [0, 12, 28, raw.length - 1]) {
      const tampered = Buffer.from(raw);
      tampered[index] ^= 0x01;
      expect(() => c.decrypt(tampered.toString('base64'), owner)).toThrow();
    }
  });

  it('refuses a ciphertext copied to another user or service', () => {
    const c = cipher();
    const encrypted = c.encrypt('ghp_secret', 'user-1:github');
    expect(() => c.decrypt(encrypted, 'user-2:github')).toThrow();
    expect(() => c.decrypt(encrypted, 'user-1:other')).toThrow();
  });

  it('cannot read data encrypted with another key', () => {
    const encrypted = cipher().encrypt('ghp_secret', owner);
    expect(() => cipher().decrypt(encrypted, owner)).toThrow();
  });

  it('refuses to start without a 32 byte key', () => {
    // ConfigService falls back to process.env: do not depend on the developer's
    vi.stubEnv('ENCRYPTION_KEY', undefined);
    expect(() => cipher(randomBytes(16))).toThrow(/32 bytes/);
    expect(() => new TokenCipher(new ConfigService({}))).toThrow();
    expect(
      () => new TokenCipher(new ConfigService({ ENCRYPTION_KEY: '' })),
    ).toThrow();
  });
});
