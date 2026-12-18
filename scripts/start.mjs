// One local command after a Git update. Install only when the lock or runtime changed.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

if (process.versions.node.split('.')[0] !== '24' || !process.env.npm_execpath) {
  console.error('Usa Node 24 e inicia o JobFinder com npm start.');
  process.exit(1);
}
const root = resolve(import.meta.dirname, '..');
const marker = resolve(root, 'node_modules/.jobfinder-install');
const hash = createHash('sha256')
  .update(readFileSync(resolve(root, 'package-lock.json')))
  .update(process.versions.modules + process.platform + process.arch)
  .digest('hex');
function run(args) {
  return spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' }).status === 0;
}
if (
  !existsSync(marker) ||
  readFileSync(marker, 'utf8') !== hash ||
  !existsSync(resolve(root, 'node_modules/vite/bin/vite.js'))
) {
  console.log('A instalar as dependências do JobFinder…');
  if (!run([process.env.npm_execpath, 'ci', '--no-fund', '--no-audit'])) process.exit(1);
  writeFileSync(marker, hash);
}
if (!process.env.CHROMIUM_PATH) {
  const { chromium } = await import('playwright-core');
  if (
    !existsSync(chromium.executablePath()) &&
    !run(['node_modules/playwright-core/cli.js', 'install', 'chromium'])
  ) {
    console.warn(
      'O Chromium não ficou instalado. Podes pesquisar vagas e configurar o navegador para o PDF mais tarde.',
    );
  }
}
await import('./dev.mjs');
