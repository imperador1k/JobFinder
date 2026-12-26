import { join } from 'node:path';
import { loadConfig } from './config/config.ts';
import { checkTelegram } from './modules/notifications/telegram.ts';

try {
  const config = loadConfig(process.env);
  const result = await checkTelegram(join(config.dataDir, 'cv'), process.env);
  if (result.ok) console.log(result.message);
  else console.error(result.message);
  if (!result.ok) process.exitCode = 1;
} catch {
  console.error('Não foi possível ler a configuração do Telegram.');
  process.exitCode = 1;
}
