import { z } from '@matilda/validation';

const booleanFlag = z.enum(['true', 'false']).transform((v) => v === 'true');

/** `1:<base64 32-byte key>,2:<base64 32-byte key>` (key ring; see EncryptionService). */
const encryptionKeys = z
  .string()
  .min(1)
  .transform((raw, ctx) => {
    const ring: Record<number, string> = {};
    for (const part of raw.split(',')) {
      const [version, key] = part.trim().split(':');
      const v = Number(version);
      if (!Number.isInteger(v) || v < 1 || !key || Buffer.from(key, 'base64').length !== 32) {
        ctx.addIssue({
          code: 'custom',
          message: 'Expected "<version>:<base64 32-byte key>" entries separated by commas',
        });
        return z.NEVER;
      }
      ring[v] = key;
    }
    return ring;
  });

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
    HOST: z.string().default('0.0.0.0'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    CORS_ORIGINS: z
      .string()
      .default('http://localhost:3000,http://localhost:3001')
      .transform((v) =>
        v
          .split(',')
          .map((o) => o.trim())
          .filter(Boolean),
      ),
    SWAGGER_ENABLED: booleanFlag.optional(),
    // Local development only: lets the sign-in page skip two-factor. Refused in any other environment.
    DEV_SKIP_MFA: booleanFlag.optional(),
    // Runtime database role (matilda_app): DML only, subject to row-level security.
    DATABASE_URL: z.string().min(1).optional(),
    REDIS_URL: z.string().min(1).optional(),
    // Key ring for encrypting secrets at rest (TOTP secrets, later payment credentials).
    APP_ENCRYPTION_KEYS: encryptionKeys.optional(),
    APP_ENCRYPTION_ACTIVE_KEY: z.coerce.number().int().min(1).optional(),
    // Shared secret that authenticates the Next.js servers when they forward the real host
    // header to the API (docs/PHASE-2-PLAN.md D2-02).
    TRUSTED_PROXY_SECRET: z.string().min(32).optional(),
    // Optional server-side pepper mixed into every password hash (Argon2 `secret`). Changing it
    // invalidates all existing passwords, so set it once before the first real account exists.
    PASSWORD_PEPPER: z.string().min(32).optional(),
    // Key that signs shopper quotes (HMAC, D5-01). A signature is a convenience only: orders recompute.
    // Without it a random key is generated per process, so quotes expire on restart.
    QUOTE_SIGNING_SECRET: z.string().min(32).optional(),
    // Public base URL of the admin app, used in invite and reset links.
    ADMIN_BASE_URL: z.url().default('http://localhost:3001'),
    // Media storage adapter (D3-09): local disk (development, or one server with a kept volume) or
    // Cloudflare R2 (D10-01). Either way it is private: files are served only through the API.
    MEDIA_STORAGE: z.enum(['local', 'r2']).default('local'),
    // R2 (MEDIA_STORAGE=r2): a private bucket and an API token limited to it (object read and write).
    R2_ACCOUNT_ID: z
      .string()
      .regex(/^[0-9a-f]{32}$/, 'The 32-character Cloudflare account ID')
      .optional(),
    R2_ACCESS_KEY_ID: z.string().min(16).optional(),
    R2_SECRET_ACCESS_KEY: z.string().min(32).optional(),
    R2_BUCKET: z
      .string()
      .regex(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/, 'An R2 bucket name')
      .optional(),
    // Only for a bucket in a jurisdiction (e.g. https://<account>.eu.r2.cloudflarestorage.com).
    R2_ENDPOINT: z.url().optional(),
    MEDIA_LOCAL_DIR: z.string().min(1).default('.media'),
    // Nightly audit seals (D10-08): keep this folder with the backups, off the server.
    AUDIT_SEAL_DIR: z.string().min(1).default('.audit-seals'),
    // Error tracking (Sentry): off unless set. The environment defaults to NODE_ENV.
    SENTRY_DSN: z.url().optional(),
    SENTRY_ENVIRONMENT: z.string().min(1).optional(),
    SENTRY_RELEASE: z.string().min(1).optional(),
    MEDIA_MAX_UPLOAD_BYTES: z.coerce.number().int().min(1024).max(52_428_800).default(10_485_760),
  })
  .superRefine((env, ctx) => {
    const strict = env.NODE_ENV === 'staging' || env.NODE_ENV === 'production';
    if (strict) {
      for (const key of [
        'DATABASE_URL',
        'APP_ENCRYPTION_KEYS',
        'APP_ENCRYPTION_ACTIVE_KEY',
        'TRUSTED_PROXY_SECRET',
        'PASSWORD_PEPPER',
        'QUOTE_SIGNING_SECRET',
        // Stock holds, order sweeps and scheduled jobs run only with Redis.
        'REDIS_URL',
      ] as const) {
        if (env[key] === undefined) {
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: `Required when NODE_ENV=${env.NODE_ENV}`,
          });
        }
      }
      // A value copied from .env.example unchanged is not a secret.
      for (const [key, value] of Object.entries(env)) {
        if (typeof value === 'string' && value.includes('REPLACE_WITH')) {
          ctx.addIssue({ code: 'custom', path: [key], message: 'Still the placeholder value' });
        }
      }
      const admin = new URL(env.ADMIN_BASE_URL).hostname;
      if (admin === 'localhost' || admin === '127.0.0.1' || admin.endsWith('.localhost')) {
        ctx.addIssue({
          code: 'custom',
          path: ['ADMIN_BASE_URL'],
          message: 'Must be the real admin address (it is used in invite and reset links)',
        });
      }
    }
    if (env.MEDIA_STORAGE === 'r2') {
      for (const key of [
        'R2_ACCOUNT_ID',
        'R2_ACCESS_KEY_ID',
        'R2_SECRET_ACCESS_KEY',
        'R2_BUCKET',
      ] as const) {
        if (env[key] === undefined) {
          ctx.addIssue({ code: 'custom', path: [key], message: 'Required when MEDIA_STORAGE=r2' });
        }
      }
    }
    if (env.DEV_SKIP_MFA && env.NODE_ENV !== 'development') {
      ctx.addIssue({
        code: 'custom',
        path: ['DEV_SKIP_MFA'],
        message: 'Skipping two-factor is allowed only when NODE_ENV=development',
      });
    }
    if (
      env.APP_ENCRYPTION_KEYS &&
      env.APP_ENCRYPTION_ACTIVE_KEY !== undefined &&
      !(env.APP_ENCRYPTION_ACTIVE_KEY in env.APP_ENCRYPTION_KEYS)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['APP_ENCRYPTION_ACTIVE_KEY'],
        message: 'Active key version is not present in APP_ENCRYPTION_KEYS',
      });
    }
  });

export type Env = Omit<z.infer<typeof envSchema>, 'SWAGGER_ENABLED' | 'DEV_SKIP_MFA'> & {
  SWAGGER_ENABLED: boolean;
  DEV_SKIP_MFA: boolean;
};

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
  }
  const data = parsed.data;
  return {
    ...data,
    SWAGGER_ENABLED: data.SWAGGER_ENABLED ?? data.NODE_ENV !== 'production',
    DEV_SKIP_MFA: data.DEV_SKIP_MFA === true && data.NODE_ENV === 'development',
  };
}

export const APP_ENV = Symbol('APP_ENV');
