import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emptyDetails, type ReviewSummary } from '@jobfinder/shared';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { openDatabase, writeTransaction, type Database } from '../../database/client.ts';
import { runMigrations } from '../../database/migrations.ts';
import { insert } from '../discovery/store.ts';
import {
  TELEGRAM_MAX_ATTEMPTS,
  TELEGRAM_RETRY_MS,
  TELEGRAM_TEST_MESSAGE,
  checkTelegram,
  formatDailyReviewMessage,
  loadTelegramConfig,
  maybeSendDailyTelegram,
  sendTelegramMessage,
  type TelegramConfig,
  type TelegramFetch,
} from './telegram.ts';

const TOKEN = '123456:TEST_TOKEN_VALID_1234567890';
const CHAT_ID = '-100987654321';
const config: TelegramConfig = {
  state: 'enabled',
  botToken: TOKEN,
  chatId: CHAT_ID,
  dailyTime: '07:00',
};
let folder: string;
let db: Database;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'jobfinder-telegram-'));
  db = openDatabase(join(folder, 'jobfinder.db'));
  runMigrations(db);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  db.close();
  rmSync(folder, { recursive: true, force: true });
});

const okFetch = () =>
  vi.fn<TelegramFetch>(async (_url, _init) => Response.json({ ok: true, result: {} }));

test('telegram stays disabled by default and requires explicit validated opt-in', async () => {
  expect(await loadTelegramConfig(folder, {})).toEqual({ state: 'disabled' });
  writeFileSync(
    join(folder, '.env.telegram'),
    `TELEGRAM_BOT_TOKEN=${TOKEN}\nTELEGRAM_CHAT_ID=${CHAT_ID}\n`,
  );
  expect(await loadTelegramConfig(folder, {})).toEqual({ state: 'disabled' });
  writeFileSync(
    join(folder, '.env.telegram'),
    `TELEGRAM_ENABLED=false\nTELEGRAM_BOT_TOKEN=${TOKEN}\nTELEGRAM_CHAT_ID=${CHAT_ID}\n`,
  );
  expect(await loadTelegramConfig(folder, {})).toEqual({ state: 'disabled' });

  writeFileSync(
    join(folder, '.env.telegram'),
    `TELEGRAM_ENABLED=true\nTELEGRAM_BOT_TOKEN=${TOKEN}\nTELEGRAM_CHAT_ID=${CHAT_ID}\nTELEGRAM_DAILY_TIME=08:30\n`,
  );
  expect(await loadTelegramConfig(folder, {})).toEqual({
    state: 'enabled',
    botToken: TOKEN,
    chatId: CHAT_ID,
    dailyTime: '08:30',
  });
  expect(await loadTelegramConfig(folder, { TELEGRAM_ENABLED: 'false' })).toEqual({
    state: 'disabled',
  });
  expect(
    await loadTelegramConfig(folder, {
      TELEGRAM_ENABLED: 'true',
      TELEGRAM_BOT_TOKEN: TOKEN,
      TELEGRAM_CHAT_ID: '42',
    }),
  ).toEqual({ state: 'enabled', botToken: TOKEN, chatId: '42', dailyTime: '07:00' });
});

test.each<[string, NodeJS.ProcessEnv]>([
  [
    'invalid enabled flag',
    { TELEGRAM_ENABLED: 'secret-flag', TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHAT_ID: '42' },
  ],
  [
    'invalid token',
    { TELEGRAM_ENABLED: 'true', TELEGRAM_BOT_TOKEN: 'secret-token-value', TELEGRAM_CHAT_ID: '42' },
  ],
  [
    'invalid chat id',
    { TELEGRAM_ENABLED: 'true', TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHAT_ID: 'secret-chat' },
  ],
  [
    'invalid daily time',
    {
      TELEGRAM_ENABLED: 'true',
      TELEGRAM_BOT_TOKEN: TOKEN,
      TELEGRAM_CHAT_ID: '42',
      TELEGRAM_DAILY_TIME: '25:00',
    },
  ],
])('rejects %s without echoing values', async (_name, env) => {
  const result = await loadTelegramConfig(folder, env);
  expect(result.state).toBe('invalid');
  expect(JSON.stringify(result)).not.toContain('secret');
  expect(JSON.stringify(result)).not.toContain(TOKEN);
  expect(JSON.stringify(result)).not.toContain('42');
});

test('daily message contains only fixed aggregate labels', () => {
  const review: ReviewSummary = {
    activeNew: 9,
    newToday: 2,
    recommended: 1,
    goodMatch: 1,
    confirmed: 2,
    promising: 1,
    reviewRequired: 4,
    incomplete: 3,
    staleAnalyses: 1,
    queue: { pending: 2, processing: 1, retryScheduled: 1, total: 4 },
    failedAnalyses: 1,
    unavailableAnalyses: 0,
    manualReview: 0,
  };
  expect(formatDailyReviewMessage(review)).toBe(
    [
      'JobFinder — revisão diária',
      'Novas hoje: 2',
      'Confirmadas: 2 (recomendadas: 1; boas correspondências: 1)',
      'Promissoras: 1',
      'Por confirmar: 4 · Incompletas: 3',
      'Fila de análise: 4',
      'Análises desatualizadas: 1 · Falhadas: 1',
    ].join('\n'),
  );
});

test('send uses the fixed Telegram endpoint and rejects invalid responses without throwing', async () => {
  const request = okFetch();
  expect(await sendTelegramMessage(config, 'mensagem fixa', { fetchImpl: request })).toBe(true);
  const [url, init] = request.mock.calls[0]!;
  expect(url).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`);
  expect(init.method).toBe('POST');
  expect(init.redirect).toBe('error');
  expect(init.signal).toBeInstanceOf(AbortSignal);
  expect(JSON.parse(String(init.body))).toEqual({
    chat_id: CHAT_ID,
    text: 'mensagem fixa',
    disable_web_page_preview: true,
  });
  expect(String(init.body)).not.toContain(TOKEN);

  const failing = vi.fn<TelegramFetch>(async () => new Response('unavailable', { status: 503 }));
  expect(await sendTelegramMessage(config, 'mensagem', { fetchImpl: failing })).toBe(false);
  const invalidJson = vi.fn<TelegramFetch>(async () => new Response('not json'));
  expect(await sendTelegramMessage(config, 'mensagem', { fetchImpl: invalidJson })).toBe(false);
  const notOk = vi.fn<TelegramFetch>(async () => Response.json({ ok: false }));
  expect(await sendTelegramMessage(config, 'mensagem', { fetchImpl: notOk })).toBe(false);
  const rejected = vi.fn<TelegramFetch>(async () => {
    throw new Error(`secret ${TOKEN}`);
  });
  expect(await sendTelegramMessage(config, 'mensagem', { fetchImpl: rejected })).toBe(false);
  const oversized = vi.fn<TelegramFetch>(async () => Response.json({ ok: true }));
  expect(await sendTelegramMessage(config, 'x'.repeat(4097), { fetchImpl: oversized })).toBe(false);
  expect(oversized).not.toHaveBeenCalled();
});

test('daily notification sends once after the scheduled time and records only timestamps', async () => {
  const first = Date.parse('2026-12-23T07:05:00.000Z');
  writeTransaction(db, () =>
    insert(db, [{ source: 'Cloudflare', id: '101', details: emptyDetails, published: first }], first),
  );
  const request = okFetch();
  expect(
    await maybeSendDailyTelegram({
      db,
      config,
      now: Date.parse('2026-12-23T06:55:00.000Z'),
      fetchImpl: request,
    }),
  ).toBe('skipped');
  expect(request).not.toHaveBeenCalled();

  expect(await maybeSendDailyTelegram({ db, config, now: first, fetchImpl: request })).toBe('sent');
  expect(request).toHaveBeenCalledOnce();
  const firstBody = JSON.parse(String(request.mock.calls[0]![1].body)) as {
    text: string;
    chat_id: string;
  };
  expect(firstBody.chat_id).toBe(CHAT_ID);
  expect(firstBody.text).toContain('Novas hoje: 1');
  expect(firstBody.text).not.toContain('Cloudflare');
  expect(firstBody.text).not.toContain('private@example.org');
  expect(firstBody.text).not.toContain('101');
  expect(db.sqlite.prepare('SELECT * FROM telegram_state').get()).toEqual({
    id: 1,
    last_sent_at: first,
    last_attempt_at: first,
    attempts: 0,
  });

  expect(await maybeSendDailyTelegram({ db, config, now: first + 60_000, fetchImpl: request })).toBe(
    'skipped',
  );
  expect(
    await maybeSendDailyTelegram({
      db,
      config: { ...config, dailyTime: '09:00' },
      now: Date.parse('2026-12-23T10:00:00.000Z'),
      fetchImpl: request,
    }),
  ).toBe('skipped');
  expect(request).toHaveBeenCalledOnce();
  const nextDay = Date.parse('2026-12-24T07:05:00.000Z');
  expect(await maybeSendDailyTelegram({ db, config, now: nextDay, fetchImpl: request })).toBe(
    'sent',
  );
  expect(request).toHaveBeenCalledTimes(2);
});

test('failed deliveries retry at most three times per day and reset on the next day', async () => {
  const now = Date.parse('2026-12-23T07:05:00.000Z');
  let calls = 0;
  const request = vi.fn<TelegramFetch>(async () => {
    calls++;
    return calls <= TELEGRAM_MAX_ATTEMPTS
      ? new Response('unavailable', { status: 503 })
      : Response.json({ ok: true });
  });
  for (let attempt = 1; attempt <= TELEGRAM_MAX_ATTEMPTS; attempt++) {
    const at = now + (attempt - 1) * TELEGRAM_RETRY_MS;
    expect(await maybeSendDailyTelegram({ db, config, now: at, fetchImpl: request })).toBe(
      'failed',
    );
    expect(
      await maybeSendDailyTelegram({ db, config, now: at + 60_000, fetchImpl: request }),
    ).toBe(attempt < TELEGRAM_MAX_ATTEMPTS ? 'skipped' : 'exhausted');
  }
  expect(
    await maybeSendDailyTelegram({
      db,
      config,
      now: now + TELEGRAM_MAX_ATTEMPTS * TELEGRAM_RETRY_MS,
      fetchImpl: request,
    }),
  ).toBe('exhausted');
  expect(request).toHaveBeenCalledTimes(TELEGRAM_MAX_ATTEMPTS);
  expect(db.sqlite.prepare('SELECT attempts FROM telegram_state').pluck().get()).toBe(
    TELEGRAM_MAX_ATTEMPTS,
  );

  const nextDay = Date.parse('2026-12-24T07:05:00.000Z');
  expect(await maybeSendDailyTelegram({ db, config, now: nextDay, fetchImpl: request })).toBe(
    'sent',
  );
  expect(request).toHaveBeenCalledTimes(TELEGRAM_MAX_ATTEMPTS + 1);
  expect(db.sqlite.prepare('SELECT attempts FROM telegram_state').pluck().get()).toBe(0);
});

test('concurrent attempts claim the daily send only once', async () => {
  const now = Date.parse('2026-12-23T07:05:00.000Z');
  const request = vi.fn<TelegramFetch>(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
    return Response.json({ ok: true });
  });
  const outcomes = await Promise.all([
    maybeSendDailyTelegram({ db, config, now, fetchImpl: request }),
    maybeSendDailyTelegram({ db, config, now, fetchImpl: request }),
  ]);
  expect(outcomes.sort()).toEqual(['sent', 'skipped']);
  expect(request).toHaveBeenCalledOnce();
});

test('telegram check reports disabled, invalid, sent and failed states without secrets', async () => {
  const request = okFetch();
  const disabled = await checkTelegram(folder, {}, request);
  expect(disabled).toMatchObject({ ok: false });
  expect(disabled.message).toContain('desativadas');
  expect(request).not.toHaveBeenCalled();

  const invalid = await checkTelegram(
    folder,
    { TELEGRAM_ENABLED: 'true', TELEGRAM_BOT_TOKEN: 'secret-token', TELEGRAM_CHAT_ID: '42' },
    request,
  );
  expect(invalid).toMatchObject({ ok: false });
  expect(invalid.message).toContain('inválida');
  expect(invalid.message).not.toContain('secret-token');
  expect(request).not.toHaveBeenCalled();

  const env = { TELEGRAM_ENABLED: 'true', TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHAT_ID: CHAT_ID };
  const sent = await checkTelegram(folder, env, request);
  expect(sent).toEqual({ ok: true, message: 'Notificação de teste Telegram enviada.' });
  expect(request).toHaveBeenCalledOnce();
  const body = JSON.parse(String(request.mock.calls[0]![1].body)) as { text: string };
  expect(body.text).toBe(TELEGRAM_TEST_MESSAGE);
  expect(body.text).not.toContain(TOKEN);
  expect(body.text).not.toContain(CHAT_ID);

  const failing = vi.fn<TelegramFetch>(async () => new Response('unavailable', { status: 503 }));
  const failed = await checkTelegram(folder, env, failing);
  expect(failed).toEqual({
    ok: false,
    message: 'Não foi possível enviar a notificação de teste Telegram.',
  });
});
