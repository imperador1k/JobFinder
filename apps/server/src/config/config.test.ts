import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { ConfigError, ITJOBS_KEY_PLACEHOLDER, loadConfig, loadItJobsKey } from './config.ts';

const production = {
  NODE_ENV: 'production',
  DATA_DIR: '/var/lib/jobfinder',
  ALLOWED_TAILSCALE_LOGIN: 'owner@example.com',
  PUBLIC_ORIGIN: 'https://server.example.ts.net:8444',
};

test('uses safe development defaults', () => {
  const config = loadConfig({});
  expect(config).toMatchObject({
    nodeEnv: 'development',
    port: 4310,
    allowedLogin: 'developer@localhost',
    publicOrigin: 'http://127.0.0.1:5173',
    logLevel: 'info',
  });
  expect(config.dataDir).toBe(resolve(import.meta.dirname, '../../../../data'));
});

test('treats empty values as missing', () => {
  expect(loadConfig({ PORT: '', DATA_DIR: ' ', LOG_LEVEL: '' })).toEqual(loadConfig({}));
});

test('resolves the data folder and database path', () => {
  const config = loadConfig({ DATA_DIR: 'x' });
  expect(config.dataDir).toBe(resolve('x'));
  expect(config.databasePath).toBe(join(resolve('x'), 'jobfinder.db'));
});

test.each(['0', '70000', 'abc', '43.5'])('rejects port %s', (PORT) => {
  expect(() => loadConfig({ PORT })).toThrow(/PORT/);
});

test('normalises the allowed login', () => {
  expect(loadConfig({ ALLOWED_TAILSCALE_LOGIN: ' Owner@Example.com ' }).allowedLogin).toBe('owner@example.com');
});

test.each(['server.ts.net', 'https://server.ts.net/path', 'ftp://server.ts.net'])(
  'rejects origin %s',
  (PUBLIC_ORIGIN) => {
    expect(() => loadConfig({ PUBLIC_ORIGIN })).toThrow(/PUBLIC_ORIGIN/);
  },
);

test('errors are ConfigErrors that never include the value', () => {
  const load = () => loadConfig({ PORT: 'hunter2', NODE_ENV: 'hunter2', PUBLIC_ORIGIN: 'hunter2' });
  expect(load).toThrow(ConfigError);
  expect(load).not.toThrow(/hunter2/);
});

describe('the ITJobs key', () => {
  test('is read only on request and never becomes part of the configuration', () => {
    const env = { ITJOBS_API_KEY: ' abc123 ' };
    expect(loadItJobsKey(env)).toBe('abc123');
    expect(JSON.stringify(loadConfig(env))).not.toContain('abc123');
  });

  test.each([undefined, '', '  ', ITJOBS_KEY_PLACEHOLDER])('%j counts as missing', (ITJOBS_API_KEY) => {
    expect(() => loadItJobsKey({ ITJOBS_API_KEY })).toThrow(ConfigError);
    expect(() => loadItJobsKey({ ITJOBS_API_KEY })).toThrow(/ITJOBS_API_KEY is missing/);
  });

  test('has this placeholder in .env.example', () => {
    const example = readFileSync(resolve(import.meta.dirname, '../../../../.env.example'), 'utf8');
    expect(example).toContain(`\nITJOBS_API_KEY=${ITJOBS_KEY_PLACEHOLDER}\n`);
  });
});

describe('production', () => {
  test('accepts a complete configuration', () => {
    expect(loadConfig(production)).toMatchObject({
      nodeEnv: 'production',
      allowedLogin: 'owner@example.com',
      publicOrigin: 'https://server.example.ts.net:8444',
    });
  });

  test.each(['DATA_DIR', 'ALLOWED_TAILSCALE_LOGIN', 'PUBLIC_ORIGIN'])('requires %s', (name) => {
    expect(() => loadConfig({ ...production, [name]: undefined })).toThrow(name);
  });

  test('refuses the development identity', () => {
    expect(() => loadConfig({ ...production, ALLOWED_TAILSCALE_LOGIN: 'Developer@localhost' })).toThrow(
      /ALLOWED_TAILSCALE_LOGIN/,
    );
  });

  test('requires an HTTPS origin', () => {
    expect(() => loadConfig({ ...production, PUBLIC_ORIGIN: 'http://server.example.ts.net' })).toThrow(
      /PUBLIC_ORIGIN/,
    );
  });
});
