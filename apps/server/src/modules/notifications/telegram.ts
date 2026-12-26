import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { parseProfile, type CandidateProfile, type ReviewSummary } from '@jobfinder/shared';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { writeTransaction, type Database } from '../../database/client.ts';
import { telegramState } from '../../database/schema.ts';
import { due, inbox } from '../discovery/store.ts';

const ENV_KEYS = ['TELEGRAM_ENABLED', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID', 'TELEGRAM_DAILY_TIME'] as const;
const TOKEN_PATTERN = /^\d{1,20}:[A-Za-z0-9_-]{20,200}$/;
const CHAT_PATTERN = /^-?\d{1,20}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const ENABLED_VALUES = new Set(['true', '1', 'yes', 'on']);
const DISABLED_VALUES = new Set(['false', '0', 'no', 'off']);
const TELEGRAM_ENDPOINT = 'https://api.telegram.org';

export const TELEGRAM_MAX_ATTEMPTS = 3;
export const TELEGRAM_RETRY_MS = 15 * 60_000;
export const TELEGRAM_TEST_MESSAGE =
  'JobFinder: notificação de teste. As notificações diárias estão ativas.';

export type TelegramFetch = (url: string, init: RequestInit) => Promise<Response>;
export type TelegramConfig = {
  state: 'enabled';
  botToken: string;
  chatId: string;
  dailyTime: string;
};
export type TelegramConfigState =
  | TelegramConfig
  | { state: 'disabled' }
  | {
      state: 'invalid';
      reason: 'invalid_config' | 'invalid_token' | 'invalid_chat_id' | 'invalid_daily_time';
    };

function validateTelegramValues(values: NodeJS.ProcessEnv): TelegramConfigState {
  const enabled = values.TELEGRAM_ENABLED?.trim().toLowerCase() ?? '';
  if (!enabled || DISABLED_VALUES.has(enabled)) return { state: 'disabled' };
  if (!ENABLED_VALUES.has(enabled)) return { state: 'invalid', reason: 'invalid_config' };
  const botToken = values.TELEGRAM_BOT_TOKEN?.trim() ?? '';
  if (!TOKEN_PATTERN.test(botToken)) return { state: 'invalid', reason: 'invalid_token' };
  const chatId = values.TELEGRAM_CHAT_ID?.trim() ?? '';
  if (!CHAT_PATTERN.test(chatId)) return { state: 'invalid', reason: 'invalid_chat_id' };
  const dailyTime = values.TELEGRAM_DAILY_TIME?.trim() || '07:00';
  if (!TIME_PATTERN.test(dailyTime)) return { state: 'invalid', reason: 'invalid_daily_time' };
  return { state: 'enabled', botToken, chatId, dailyTime };
}

/**
 * Optional private configuration for Telegram. Environment variables win when any Telegram variable
 * is set; otherwise the private cv/.env.telegram file is read. Disabled unless explicitly enabled.
 * Returned errors are fixed labels and never include token or chat values.
 */
export async function loadTelegramConfig(
  folder: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<TelegramConfigState> {
  if (ENV_KEYS.some((key) => env[key]?.trim())) return validateTelegramValues(env);
  let content: string;
  try {
    content = await readFile(join(folder, '.env.telegram'), 'utf8');
  } catch (error) {
    return (error as NodeJS.ErrnoException)?.code === 'ENOENT'
      ? { state: 'disabled' }
      : { state: 'invalid', reason: 'invalid_config' };
  }
  try {
    return validateTelegramValues(parseEnv(content));
  } catch {
    return { state: 'invalid', reason: 'invalid_config' };
  }
}

/** Fixed aggregate-only message. It contains counts and fixed labels, never vacancy or candidate data. */
export function formatDailyReviewMessage(review: ReviewSummary): string {
  return [
    'JobFinder — revisão diária',
    `Novas hoje: ${review.newToday}`,
    `Confirmadas: ${review.confirmed} (recomendadas: ${review.recommended}; boas correspondências: ${review.goodMatch})`,
    `Promissoras: ${review.promising}`,
    `Por confirmar: ${review.reviewRequired} · Incompletas: ${review.incomplete}`,
    `Fila de análise: ${review.queue.total}`,
    `Análises desatualizadas: ${review.staleAnalyses} · Falhadas: ${review.failedAnalyses}`,
  ].join('\n');
}

const telegramResponse = z.object({ ok: z.literal(true) });
const messageText = z.string().min(1).max(4096);

/** Sends one plain-text Telegram message with a fixed endpoint, timeout and no redirects. */
export async function sendTelegramMessage(
  config: TelegramConfig,
  text: string,
  options: { fetchImpl?: TelegramFetch; signal?: AbortSignal } = {},
): Promise<boolean> {
  const parsed = messageText.safeParse(text);
  if (!parsed.success) return false;
  const timeout = AbortSignal.timeout(8000);
  const signal = options.signal ? AbortSignal.any([timeout, options.signal]) : timeout;
  try {
    const response = await (options.fetchImpl ?? fetch)(
      `${TELEGRAM_ENDPOINT}/bot${config.botToken}/sendMessage`,
      {
        method: 'POST',
        redirect: 'error',
        signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: config.chatId,
          text: parsed.data,
          disable_web_page_preview: true,
        }),
      },
    );
    if (!response.ok) return false;
    return telegramResponse.safeParse(await response.json()).success;
  } catch {
    return false;
  }
}

/** Explicit manual connectivity check used by the CLI. Never returns credentials. */
export async function checkTelegram(
  folder: string,
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl?: TelegramFetch,
): Promise<{ ok: boolean; message: string }> {
  const config = await loadTelegramConfig(folder, env);
  if (config.state === 'disabled') {
    return {
      ok: false,
      message:
        'Notificações Telegram desativadas. Ativa TELEGRAM_ENABLED=true e configura as credenciais.',
    };
  }
  if (config.state === 'invalid') {
    return {
      ok: false,
      message:
        'Configuração Telegram inválida. Confirma TELEGRAM_ENABLED, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID e TELEGRAM_DAILY_TIME.',
    };
  }
  const sent = await sendTelegramMessage(config, TELEGRAM_TEST_MESSAGE, { fetchImpl });
  return sent
    ? { ok: true, message: 'Notificação de teste Telegram enviada.' }
    : { ok: false, message: 'Não foi possível enviar a notificação de teste Telegram.' };
}

const lisbonDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Lisbon',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const dayOf = (time: number) => lisbonDate.format(new Date(time));

async function readCandidate(dataDir?: string): Promise<CandidateProfile | undefined> {
  if (!dataDir) return undefined;
  try {
    return parseProfile(JSON.parse(await readFile(join(dataDir, 'cv', 'profile.json'), 'utf8')));
  } catch {
    return undefined;
  }
}

export type DailyTelegramOutcome = 'sent' | 'failed' | 'skipped' | 'exhausted';

export interface DailyTelegramDependencies {
  db: Database;
  config: TelegramConfig;
  now: number;
  dataDir?: string;
  signal?: AbortSignal;
  fetchImpl?: TelegramFetch;
}

/**
 * Sends at most one aggregate daily summary per Lisbon day after dailyTime. Persistent state keeps
 * retries to at most three attempts per day, spaced at least TELEGRAM_RETRY_MS apart. Failures never
 * throw to the worker and no credentials are persisted or logged.
 */
export async function maybeSendDailyTelegram({
  db,
  config,
  now,
  dataDir,
  signal,
  fetchImpl,
}: DailyTelegramDependencies): Promise<DailyTelegramOutcome> {
  if (signal?.aborted) return 'skipped';
  const claim = writeTransaction(db, () => {
    const state = db.orm.select().from(telegramState).where(eq(telegramState.id, 1)).get();
    if (state?.lastSentAt != null && dayOf(state.lastSentAt) === dayOf(now)) return 'skipped' as const;
    if (!due(now, undefined, config.dailyTime)) return 'skipped' as const;
    const sameDay = state?.lastAttemptAt != null && dayOf(state.lastAttemptAt) === dayOf(now);
    const attempts = sameDay ? state.attempts : 0;
    if (attempts >= TELEGRAM_MAX_ATTEMPTS) return 'exhausted' as const;
    if (sameDay && state?.lastAttemptAt != null && now - state.lastAttemptAt < TELEGRAM_RETRY_MS) {
      return 'skipped' as const;
    }
    const nextAttempts = attempts + 1;
    db.orm
      .insert(telegramState)
      .values({
        id: 1,
        lastSentAt: state?.lastSentAt ?? null,
        lastAttemptAt: now,
        attempts: nextAttempts,
      })
      .onConflictDoUpdate({
        target: telegramState.id,
        set: { lastAttemptAt: now, attempts: nextAttempts },
      })
      .run();
    return 'send' as const;
  });
  if (claim !== 'send') return claim;

  try {
    const candidate = await readCandidate(dataDir);
    const text = formatDailyReviewMessage(inbox(db, candidate, now).review);
    if (!(await sendTelegramMessage(config, text, { fetchImpl, signal }))) return 'failed';
  } catch {
    return 'failed';
  }
  writeTransaction(db, () => {
    db.orm
      .update(telegramState)
      .set({ lastSentAt: now, attempts: 0 })
      .where(eq(telegramState.id, 1))
      .run();
  });
  return 'sent';
}
