import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { stdin, stdout } from 'node:process';
import { loadConfig } from './config/config.ts';
import { chooseProjects } from './modules/cv/groq.ts';

async function hiddenKey() {
  if (!stdin.isTTY || !stdout.isTTY) throw Error();
  const raw = stdin.isRaw;
  stdin.setRawMode(true);
  try {
    stdout.write('Chave Groq (oculta, Enter para guardar, Ctrl+C para cancelar): ');
    return await new Promise<string>((resolve, reject) => {
      let key = '';
      function read(chunk: Buffer) {
        for (const byte of chunk) {
          if (byte === 13 || byte === 10) {
            stdin.off('data', read);
            if (/^gsk_[a-zA-Z0-9_-]{16,200}$/.test(key)) resolve(key);
            else reject(Error());
            return;
          }
          if (byte === 8 || byte === 127) key = key.slice(0, -1);
          else if (byte < 33 || byte > 126 || key.length >= 204) {
            stdin.off('data', read);
            reject(Error());
            return;
          } else key += String.fromCharCode(byte);
        }
      }
      stdin.on('data', read);
    });
  } finally {
    stdin.pause();
    stdin.setRawMode(raw);
    stdout.write('\n');
  }
}

async function main() {
  const folder = join(loadConfig(process.env).dataDir, 'cv');
  if (process.argv.length !== 3) throw Error();
  if (process.argv[2] === 'setup') {
    if (process.env.GROQ_API_KEY?.trim()) {
      console.log('GROQ_API_KEY já está definida no ambiente. Usa npm run groq:check.');
      return;
    }
    const key = await hiddenKey();
    await mkdir(folder, { recursive: true, mode: 0o700 });
    await writeFile(join(folder, '.env.groq'), 'GROQ_API_KEY=' + key + '\n', { flag: 'wx', mode: 0o600 });
    console.log('Chave guardada localmente. Usa npm run groq:check para testar.');
    return;
  }
  if (process.argv[2] !== 'check') throw Error();
  const sample = { name: 'Example', stack: 'Example', bullets: ['Example'] };
  const result = await chooseProjects(
    folder,
    [
      { ...sample, tags: ['LINUX'] },
      { ...sample, tags: ['NODEJS'] },
    ],
    { role: 'LINUX_ADMINISTRATION', skills: ['LINUX'] },
  );
  if (!result) {
    console.error('Sem resposta válida. Confirma a configuração, a ligação, o modelo e a quota da Groq.');
    process.exitCode = 1;
  } else console.log('Groq respondeu com uma seleção válida para o exemplo fictício.');
}
main().catch((err: unknown) => {
  console.error(
    (err as NodeJS.ErrnoException)?.code === 'EEXIST'
      ? 'O ficheiro .env.groq já existe. Não foi substituído.'
      : 'Operação cancelada ou configuração inválida. Usa um terminal local sem argumentos adicionais.',
  );
  process.exitCode = 1;
});
