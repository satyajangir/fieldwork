import { z } from 'zod';
export const config = z
  .object({
    MONGODB_URI: z.string().startsWith('mongodb'),
    SESSION_SECRET: z.string().min(32),
    ADMIN_EMAIL: z.email(),
    ADMIN_PASSWORD_HASH: z
      .string()
      .regex(
        /^\$2[aby]\$1[2-5]\$[./A-Za-z0-9]{53}$/,
        'Use a bcrypt hash with cost 12–15.'
      ),
    APP_ORIGIN: z.string().min(1),
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    TRUST_PROXY: z.enum(['0', '1']).default('0'),
  })
  .parse(process.env);
const origins = config.APP_ORIGIN.split(',')
  .map((o) => o.trim())
  .filter(Boolean);
if (origins.length === 0) throw new Error('APP_ORIGIN must contain at least one origin.');
for (const o of origins) {
  if (config.NODE_ENV === 'production' && !o.startsWith('https://'))
    throw new Error('Production APP_ORIGIN requires HTTPS.');
  if (new URL(o).origin !== o)
    throw new Error(
      'APP_ORIGIN entries must be origins without a trailing slash or path.'
    );
}
