// Starts everything for development. Ctrl+C stops it all.
import { spawn, spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const tsc = resolve(root, 'node_modules/typescript/bin/tsc');
const vite = resolve(root, 'node_modules/vite/bin/vite.js');

for (const args of [[tsc, '-b'], ['apps/server/dist/migrate.main.js']]) {
  const { status } = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
  if (status !== 0) process.exit(status ?? 1);
}

const children = [
  [tsc, '-b', '--watch', '--preserveWatchOutput'],
  ['--watch', 'apps/server/dist/api.main.js'],
  ['--watch', 'apps/server/dist/worker.main.js'],
  [vite, 'apps/web'],
].map((args) => spawn(process.execPath, args, { cwd: root, stdio: 'inherit' }));

function stopAll() {
  for (const child of children) child.kill();
}

for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, stopAll);
for (const child of children) child.once('exit', stopAll);
