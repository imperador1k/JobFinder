import { join, resolve } from 'node:path';
import { z } from 'zod';

/** Added by the Vite proxy during development. Production configuration rejects it. */
const DEVELOPMENT_LOGIN = 'developer@localhost';
const DEVELOPMENT_ORIGIN = 'http://127.0.0.1:5173';

// The same relative path works from src/config and dist/config.
const DEVELOPMENT_DATA_DIR = resolve(import.meta.dirname, '../../../../data');

export class ConfigError extends Error {
  override name = 'ConfigError';
}

function isOrigin(value: string): boolean {
  const url = URL.parse(value);
  return url !== null && ['http:', 'https:'].includes(url.protocol) && url.origin === value;
}

const portMessage = 'must be a whole number from 1 to 65535';

const environmentSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number(portMessage).int(portMessage).min(1, portMessage).max(65535, portMessage).default(4310),
    DATA_DIR: z.string().optional(),
    ALLOWED_TAILSCALE_LOGIN: z.string().toLowerCase().optional(),
    PUBLIC_ORIGIN: z.string().refine(isOrigin, 'must be an origin such as https://server.example.ts.net:8444').optional(),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  })
  .superRefine((env, context) => {
    if (env.NODE_ENV !== 'production') return;
    const problem = (name: string, message: string) => context.addIssue({ code: 'custom', path: [name], message });

    for (const name of ['DATA_DIR', 'ALLOWED_TAILSCALE_LOGIN', 'PUBLIC_ORIGIN'] as const) {
      if (env[name] === undefined) problem(name, 'is required in production');
    }
    if (env.ALLOWED_TAILSCALE_LOGIN === DEVELOPMENT_LOGIN) {
      problem('ALLOWED_TAILSCALE_LOGIN', 'must not be the development identity in production');
    }
    if (env.PUBLIC_ORIGIN?.startsWith('http:')) problem('PUBLIC_ORIGIN', 'must use https in production');
  });

export interface Config {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  dataDir: string;
  databasePath: string;
  allowedLogin: string;
  publicOrigin: string;
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace';
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const provided = Object.fromEntries(
    Object.keys(environmentSchema.shape).map((name) => [name, env[name]?.trim() || undefined]),
  );

  const result = environmentSchema.safeParse(provided);
  if (!result.success) {
    // Only names and fixed messages: a misplaced secret must never reach the logs.
    const problems = result.error.issues.map((issue) => `${issue.path.join('.')} ${issue.message}`);
    throw new ConfigError(`Invalid configuration: ${problems.join('; ')}`);
  }

  const values = result.data;
  const dataDir = values.DATA_DIR ? resolve(values.DATA_DIR) : DEVELOPMENT_DATA_DIR;
  return {
    nodeEnv: values.NODE_ENV,
    port: values.PORT,
    dataDir,
    databasePath: join(dataDir, 'jobfinder.db'),
    allowedLogin: values.ALLOWED_TAILSCALE_LOGIN ?? DEVELOPMENT_LOGIN,
    publicOrigin: values.PUBLIC_ORIGIN ?? DEVELOPMENT_ORIGIN,
    logLevel: values.LOG_LEVEL,
  };
}
