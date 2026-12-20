import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseProfile, type CandidateProfile } from '@jobfinder/shared';
import { loadConfig } from './config/config.ts';
import { openDatabaseReadOnly } from './database/client.ts';
import { diagnose, formatDiagnosis } from './modules/discovery/diagnose.ts';

function localProfile(dataDir: string): CandidateProfile | undefined {
  const path = join(dataDir, 'cv', 'profile.json');
  if (!existsSync(path)) return undefined;
  try {
    return parseProfile(JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    return undefined;
  }
}

const config = loadConfig(process.env);
if (!existsSync(config.databasePath)) {
  console.error(`Base de dados não encontrada em ${config.databasePath}. Define DATA_DIR corretamente.`);
  process.exitCode = 1;
} else {
  const db = openDatabaseReadOnly(config.databasePath);
  try {
    const candidate = localProfile(config.dataDir);
    const diagnosis = diagnose(db, candidate, Date.now());
    if (process.argv.includes('--json')) console.log(JSON.stringify(diagnosis, null, 2));
    else console.log(formatDiagnosis(diagnosis));
  } catch (error) {
    const code = (error as { code?: string }).code ?? '';
    console.error(
      /no such table/i.test(String(error))
        ? 'A base de dados não tem o esquema atual. Para e atualiza com "npm run db:migrate" (API e worker parados) antes do diagnóstico.'
        : `Não foi possível ler a base de dados (${code || 'erro local'}). Nenhum dado foi alterado.`,
    );
    process.exitCode = 1;
  } finally {
    db.close();
  }
}
