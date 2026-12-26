import { randomBytes } from 'node:crypto';
import { loadEnv } from './env';

const key = (): string => randomBytes(32).toString('base64');

/** Everything a live API needs. */
const live = () => ({
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://x',
  REDIS_URL: 'redis://redis:6379',
  ADMIN_BASE_URL: 'https://admin.example.com',
  APP_ENCRYPTION_KEYS: `1:${key()}`,
  APP_ENCRYPTION_ACTIVE_KEY: '1',
  TRUSTED_PROXY_SECRET: 'x'.repeat(32),
  PASSWORD_PEPPER: 'p'.repeat(32),
  QUOTE_SIGNING_SECRET: 'q'.repeat(32),
});

describe('loadEnv', () => {
  it('applies defaults', () => {
    const env = loadEnv({});
    expect(env.PORT).toBe(4000);
    expect(env.NODE_ENV).toBe('development');
    expect(env.CORS_ORIGINS).toEqual(['http://localhost:3000', 'http://localhost:3001']);
    expect(env.SWAGGER_ENABLED).toBe(true);
  });

  it('allows skipping two-factor only in development, and never by default', () => {
    expect(loadEnv({}).DEV_SKIP_MFA).toBe(false);
    expect(loadEnv({ DEV_SKIP_MFA: 'true' }).DEV_SKIP_MFA).toBe(true);
    for (const NODE_ENV of ['test', 'staging', 'production']) {
      expect(() => loadEnv({ NODE_ENV, DEV_SKIP_MFA: 'true' })).toThrow(/DEV_SKIP_MFA/);
    }
  });

  it('disables swagger by default in production', () => {
    const base = live();
    expect(loadEnv(base).SWAGGER_ENABLED).toBe(false);
    expect(loadEnv({ ...base, SWAGGER_ENABLED: 'true' }).SWAGGER_ENABLED).toBe(true);
  });

  it('parses and trims CORS origins', () => {
    expect(loadEnv({ CORS_ORIGINS: ' https://a.test , https://b.test ' }).CORS_ORIGINS).toEqual([
      'https://a.test',
      'https://b.test',
    ]);
  });

  it('fails fast on invalid values', () => {
    expect(() => loadEnv({ PORT: 'not-a-port' })).toThrow(/Invalid environment configuration/);
  });

  it('requires secrets and database in production and staging', () => {
    for (const NODE_ENV of ['production', 'staging']) {
      expect(() => loadEnv({ NODE_ENV })).toThrow(/DATABASE_URL.*Required/s);
    }
  });

  it('starts a live API only with Redis, real secrets and the real admin address', () => {
    for (const NODE_ENV of ['production', 'staging']) {
      expect(loadEnv({ ...live(), NODE_ENV }).NODE_ENV).toBe(NODE_ENV);
      const { REDIS_URL: _redis, ...noRedis } = live();
      expect(() => loadEnv({ ...noRedis, NODE_ENV })).toThrow(/REDIS_URL.*Required/s);
      expect(() =>
        loadEnv({
          ...live(),
          NODE_ENV,
          PASSWORD_PEPPER: 'REPLACE_WITH_RANDOM_SECRET_OF_AT_LEAST_32_CHARS',
        }),
      ).toThrow(/PASSWORD_PEPPER.*placeholder/s);
      expect(() =>
        loadEnv({ ...live(), NODE_ENV, ADMIN_BASE_URL: 'http://localhost:3001' }),
      ).toThrow(/ADMIN_BASE_URL/);
    }
    // Development keeps its local defaults.
    expect(
      loadEnv({ PASSWORD_PEPPER: 'REPLACE_WITH_RANDOM_SECRET_OF_AT_LEAST_32_CHARS' }).NODE_ENV,
    ).toBe('development');
  });

  it('validates the encryption key ring', () => {
    expect(() => loadEnv({ APP_ENCRYPTION_KEYS: '1:short' })).toThrow(/32-byte/);
    expect(() =>
      loadEnv({ APP_ENCRYPTION_KEYS: `1:${key()}`, APP_ENCRYPTION_ACTIVE_KEY: '2' }),
    ).toThrow(/Active key version/);
  });
});
