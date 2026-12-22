// Local browser end-to-end validation for JobFinder.
// Uses only a temporary synthetic DATA_DIR, the built web bundle served by the local API,
// and local Chromium; it never touches data/ or calls external providers.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

if (process.versions.node.split('.')[0] !== '24') {
  console.error('Use Node.js 24 (engines: >=24 <25).');
  process.exit(1);
}

const repo = resolve(import.meta.dirname, '..');
const load = (path) => import(pathToFileURL(resolve(repo, path)).href);
for (const artifact of [
  'packages/shared/dist/index.js',
  'apps/server/dist/api.main.js',
  'apps/web/dist/index.html',
]) {
  if (!existsSync(resolve(repo, artifact))) {
    throw new Error(`Missing ${artifact}. Run "npm run build" first.`);
  }
}

const port = process.env.E2E_PORT ? Number(process.env.E2E_PORT) : 4311;
assert.ok(Number.isInteger(port) && port > 0 && port < 65536, 'E2E_PORT must be a valid TCP port.');
const origin = `http://127.0.0.1:${port}`;
const login = 'e2e@localhost';
const headers = { 'tailscale-user-login': login };
const delay = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

async function portIsFree(value) {
  return new Promise((resolvePromise) => {
    const server = net.createServer();
    server.once('error', () => resolvePromise(false));
    server.listen(value, '127.0.0.1', () => server.close(() => resolvePromise(true)));
  });
}
if (!(await portIsFree(port))) {
  throw new Error(`Port ${port} is already in use. Stop any process using it or set E2E_PORT to a free port.`);
}

const folder = mkdtempSync(join(tmpdir(), 'jobfinder-e2e-'));
const profilePath = join(folder, 'cv', 'profile.json');
const syntheticProfile = {
  version: 2,
  personal: {
    fullName: 'Example Candidate',
    email: 'example@example.org',
    location: 'Lisboa',
    github: 'example',
    linkedin: 'example',
  },
  headlines: [
    { id: 'headline-1', title: 'Junior Backend Developer', tags: ['BACKEND_DEVELOPMENT', 'NODEJS'] },
  ],
  summaries: [
    {
      id: 'summary-1',
      text: 'Fictional candidate summary for local browser validation.',
      tags: ['BACKEND_DEVELOPMENT', 'NODEJS', 'LINUX'],
      aiTextConsent: false,
    },
  ],
  skills: [
    {
      id: 'skill-1',
      name: 'Node.js',
      category: 'Backend',
      projectIds: ['project-1'],
      professionalUse: false,
      includeInCv: true,
      tags: ['NODEJS'],
    },
    {
      id: 'skill-2',
      name: 'Linux',
      category: 'Systems',
      projectIds: ['project-1'],
      professionalUse: false,
      includeInCv: true,
      tags: ['LINUX'],
    },
  ],
  projects: [
    {
      id: 'project-1',
      name: 'Example API',
      category: 'personal_project',
      technologies: ['Node.js', 'Linux'],
      bullets: [{ id: 'bullet-1', text: 'Build a fictional local API for testing.' }],
      features: [],
      problemsSolved: [],
      decisions: [],
      results: [],
      visibility: 'public',
      includeInCv: true,
      aiTextConsent: false,
      tags: ['NODEJS', 'LINUX'],
    },
  ],
  experience: [],
  education: [{ id: 'education-1', degree: 'BSc in Computer Engineering', modules: [] }],
  languages: [{ id: 'language-1', language: 'Portuguese', level: 'Native', selfAssessment: false }],
};
mkdirSync(join(folder, 'cv'), { recursive: true });
writeFileSync(profilePath, JSON.stringify(syntheticProfile, null, 2) + '\n');
const profileBefore = readFileSync(profilePath);

const { openDatabase, writeTransaction } = await load('apps/server/dist/database/client.js');
const { runMigrations } = await load('apps/server/dist/database/migrations.js');
const { insert } = await load('apps/server/dist/modules/discovery/store.js');
const { emptyDetails } = await load('packages/shared/dist/index.js');

const db = openDatabase(join(folder, 'jobfinder.db'));
runMigrations(db);
const now = Date.parse('2026-12-21T12:00:00Z');
const ideal = {
  ...emptyDetails,
  role: 'BACKEND_DEVELOPMENT',
  skills: ['NODEJS', 'LINUX'],
  seniority: 'JUNIOR',
  finalYear: 'yes',
  yearsRequired: 0,
  model: 'remote',
  portugal: 'yes',
  period: 'classes',
  workload: 'full_time',
  hours: 'fixed',
  end: '16:30',
  contract: 'permanent',
  paid: 'yes',
  minimumConfirmed: 'yes',
};
writeTransaction(db, () => {
  insert(
    db,
    [
      { source: 'Cloudflare', id: '201', details: { ...emptyDetails }, published: now },
      { source: 'Cloudflare', id: '202', details: ideal, published: now },
      {
        source: 'Cloudflare',
        id: '203',
        details: { ...ideal, role: 'LINUX_ADMINISTRATION', skills: ['LINUX', 'DOCKER'] },
        published: now,
      },
    ],
    now,
  );
});
db.close();

const logs = [];
const api = spawn(process.execPath, ['apps/server/dist/api.main.js'], {
  cwd: repo,
  env: {
    ...process.env,
    DATA_DIR: folder,
    PORT: String(port),
    LOG_LEVEL: 'error',
    NODE_ENV: 'development',
    ALLOWED_TAILSCALE_LOGIN: login,
    PUBLIC_ORIGIN: origin,
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
for (const stream of [api.stdout, api.stderr]) {
  stream.on('data', (chunk) => logs.push(chunk.toString()));
}

async function apiGet(path) {
  const res = await fetch(origin + path, { headers });
  assert.equal(res.status, 200, `GET ${path} returned ${res.status}`);
  return res.json();
}
async function waitForServer() {
  const deadline = Date.now() + 30000;
  let last;
  while (Date.now() < deadline) {
    if (api.exitCode !== null) throw new Error(`API exited early with code ${api.exitCode}`);
    try {
      const res = await fetch(origin + '/api/v1/discovery', { headers });
      if (res.ok) return;
      last = res.status;
    } catch (error) {
      last = String(error);
    }
    await delay(250);
  }
  throw new Error(`Timed out waiting for ${origin}: ${last}`);
}

let browser;
try {
  await waitForServer();
  const { chromium } = createRequire(join(repo, 'package.json'))('playwright-core');
  const executablePath = process.env.CHROMIUM_PATH?.trim();
  if (executablePath && !existsSync(executablePath)) {
    throw new Error(`CHROMIUM_PATH does not exist: ${executablePath}`);
  }
  browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  });

  const card = (page, id) => page.locator('.card').filter({ hasText: 'Cloudflare #' + id });
  const showAll = async (page) => {
    await page.locator('#role-filter').selectOption('all');
    await page.locator('select[aria-label="Avaliação"]').selectOption('all');
  };
  const waitCardCount = (page, count) =>
    page.waitForFunction((expected) => document.querySelectorAll('.card').length === expected, count);
  const waitNavCount = (page, label, expected) =>
    page.waitForFunction(
      ({ label, expected }) => {
        const button = [...document.querySelectorAll('nav button')].find((el) =>
          el.textContent?.includes(label),
        );
        return button?.querySelector('b')?.textContent?.trim() === expected;
      },
      { label, expected },
    );
  const watchErrors = (page, errors) => {
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push('console: ' + message.text());
    });
    page.on('pageerror', (error) => errors.push('pageerror: ' + error.message));
  };

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
    extraHTTPHeaders: headers,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  const errors = [];
  watchErrors(page, errors);

  // 1. Manual details: complete an incomplete synthetic vacancy through the dialog and reload.
  await page.goto(origin + '/', { waitUntil: 'networkidle' });
  await showAll(page);
  await waitCardCount(page, 3);
  const manualCard = card(page, '201');
  assert.equal((await manualCard.locator('.tag').textContent())?.trim(), 'Incompleta');
  await manualCard.getByRole('button', { name: 'Editar condições' }).click();
  const dialog = page.locator('dialog');
  await dialog.waitFor({ state: 'visible' });
  const form = dialog.locator('form');
  const escapePattern = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const field = (title, selector) =>
    form
      .locator('label')
      .filter({ has: page.locator(selector) })
      .filter({ hasText: new RegExp('^\\s*' + escapePattern(title)) })
      .locator(selector);
  await field('Função', 'select').selectOption('BACKEND_DEVELOPMENT');
  await field('Nível', 'select').selectOption('JUNIOR');
  await field('Regime', 'select').selectOption('remote');
  await field('Aceita trabalho em Portugal?', 'select').selectOption('yes');
  await field('Aceita finalistas?', 'select').selectOption('yes');
  await field('Anos profissionais exigidos (obrigatórios)', 'input').fill('0');
  await field('Contrato', 'select').selectOption('permanent');
  await field('Remunerado?', 'select').selectOption('yes');
  await field('Cumpre o mínimo aplicável?', 'select').selectOption('yes');
  await field('Carga horária', 'select').selectOption('full_time');
  await field('Horário', 'select').selectOption('fixed');
  await field('Saída (hora de Lisboa)', 'input').fill('16:30');
  await field('Período abrangido', 'select').selectOption('classes');
  const skills = form.locator('details.multi').filter({ hasText: 'Competências pedidas' });
  await skills.locator('summary').click();
  await skills.getByRole('checkbox', { name: 'Nodejs', exact: true }).check();
  await skills.getByRole('checkbox', { name: 'Linux', exact: true }).check();
  await form.getByRole('button', { name: 'Guardar e avaliar' }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => {
    const target = [...document.querySelectorAll('.card')].find((el) =>
      el.textContent?.includes('Cloudflare #201'),
    );
    return target?.querySelector('.tag')?.textContent?.trim() === 'Excelente oportunidade';
  });
  const afterManual = await apiGet('/api/v1/discovery');
  const item201 = afterManual.items.find((item) => item.source === 'Cloudflare' && item.id === '201');
  assert.equal(item201?.details.role, 'BACKEND_DEVELOPMENT');
  assert.equal(item201?.details.seniority, 'JUNIOR');
  assert.equal(item201?.details.model, 'remote');
  assert.deepEqual([...item201.details.skills].sort(), ['LINUX', 'NODEJS']);
  assert.equal(item201?.match.status, 'recommended');
  const manualNotice = (await page.locator('article [role="status"]').first().textContent())?.trim();
  assert.equal(manualNotice, 'Alterações guardadas.');

  await page.reload({ waitUntil: 'networkidle' });
  await showAll(page);
  await waitCardCount(page, 3);
  const manualReloaded = card(page, '201');
  assert.equal((await manualReloaded.locator('.tag').textContent())?.trim(), 'Excelente oportunidade');
  const manualReloadedText = (await manualReloaded.textContent()) ?? '';
  assert.match(manualReloadedText, /Backend/);
  assert.match(manualReloadedText, /Remoto/);

  // 2. Application state: saved -> applied -> ignored, with tab counts and reload persistence.
  const stateCard = card(page, '203');
  const stateSelect = stateCard.locator('select[aria-label="Estado da vaga"]');
  assert.equal(await stateSelect.inputValue(), 'new');
  await stateSelect.selectOption('saved');
  await card(page, '203').waitFor({ state: 'hidden' });
  await waitNavCount(page, 'Guardadas', '1');
  assert.equal(
    (await apiGet('/api/v1/discovery')).items.find((item) => item.id === '203')?.state,
    'saved',
  );
  await page.locator('nav button', { hasText: 'Guardadas' }).click();
  await card(page, '203').waitFor({ state: 'visible' });
  assert.equal(await card(page, '203').locator('select[aria-label="Estado da vaga"]').inputValue(), 'saved');
  await card(page, '203').locator('select[aria-label="Estado da vaga"]').selectOption('applied');
  await card(page, '203').waitFor({ state: 'hidden' });
  await waitNavCount(page, 'Candidaturas', '1');
  await page.locator('nav button', { hasText: 'Candidaturas' }).click();
  await card(page, '203').waitFor({ state: 'visible' });
  assert.equal(await card(page, '203').locator('select[aria-label="Estado da vaga"]').inputValue(), 'applied');
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('nav button', { hasText: 'Candidaturas' }).click();
  await card(page, '203').waitFor({ state: 'visible' });
  assert.equal(await card(page, '203').locator('select[aria-label="Estado da vaga"]').inputValue(), 'applied');
  assert.equal(
    (await apiGet('/api/v1/discovery')).items.find((item) => item.id === '203')?.state,
    'applied',
  );
  await card(page, '203').locator('select[aria-label="Estado da vaga"]').selectOption('ignored');
  await card(page, '203').waitFor({ state: 'hidden' });
  await waitNavCount(page, 'Ignoradas', '1');
  await page.locator('nav button', { hasText: 'Ignoradas' }).click();
  await card(page, '203').waitFor({ state: 'visible' });
  assert.equal(await card(page, '203').locator('select[aria-label="Estado da vaga"]').inputValue(), 'ignored');
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('nav button', { hasText: 'Ignoradas' }).click();
  await card(page, '203').waitFor({ state: 'visible' });
  assert.equal(await card(page, '203').locator('select[aria-label="Estado da vaga"]').inputValue(), 'ignored');
  assert.equal(
    (await apiGet('/api/v1/discovery')).items.find((item) => item.id === '203')?.state,
    'ignored',
  );

  // 3. CV flow: preview locally, edit only for this vacancy, approve, archive and download.
  await page.locator('nav button', { hasText: 'Novas' }).click();
  await showAll(page);
  await waitCardCount(page, 2);
  const cvCard = card(page, '202');
  const cvPanel = cvCard.locator('details.cv-panel');
  await cvPanel.locator('summary').click();
  await cvPanel.getByRole('button', { name: 'Gerar pré-visualização' }).click();
  await cvPanel.locator('.cv-preview').waitFor({ state: 'visible', timeout: 60000 });
  const cvStatus = cvPanel.locator('p[role="status"]');
  assert.match((await cvStatus.textContent()) ?? '', /Pré-visualização gerada\./);
  const previewText = (await cvPanel.textContent()) ?? '';
  assert.match(previewText, /Local \(sem IA\)/);
  assert.match(previewText, /Seleção local determinística/);
  assert.match(previewText, /Example API/);
  const iframe = cvPanel.locator('iframe[title="Pré-visualização do CV"]');
  const draftSrc = await iframe.getAttribute('src');
  assert.ok(draftSrc?.startsWith('data:application/pdf;base64,'));
  const draftPdf = Buffer.from(draftSrc.slice('data:application/pdf;base64,'.length), 'base64');
  assert.equal(draftPdf.subarray(0, 5).toString(), '%PDF-');

  await cvPanel.locator('summary', { hasText: 'Editar conteúdo desta vaga' }).click();
  await cvPanel
    .locator('.cv-preview label')
    .filter({ has: page.locator('textarea') })
    .filter({ hasText: /^\s*Resumo/ })
    .locator('textarea')
    .fill('Resumo editado apenas para esta vaga.');
  assert.match((await cvStatus.textContent()) ?? '', /Alterações apenas nesta vaga/);
  const approveButton = () => cvPanel.getByRole('button', { name: /Aprovar|Atualiza primeiro/ });
  assert.equal(await approveButton().isDisabled(), true);
  await cvPanel.getByRole('button', { name: 'Atualizar pré-visualização' }).click();
  await cvStatus.filter({ hasText: 'Pré-visualização atualizada.' }).waitFor({ state: 'visible', timeout: 60000 });
  assert.equal(await approveButton().isEnabled(), true);
  const updatedSrc = await iframe.getAttribute('src');
  assert.notEqual(updatedSrc, draftSrc);
  assert.equal(Buffer.compare(readFileSync(profilePath), profileBefore), 0);

  const [approvedDownload] = await Promise.all([
    page.waitForEvent('download', { timeout: 60000 }),
    approveButton().click(),
  ]);
  const approvedBytes = readFileSync(await approvedDownload.path());
  assert.equal(approvedDownload.suggestedFilename(), 'CV-Cloudflare-202-v1.pdf');
  assert.equal(approvedBytes.subarray(0, 5).toString(), '%PDF-');
  await cvStatus.filter({ hasText: 'PDF aprovado e guardado' }).waitFor({ state: 'visible', timeout: 60000 });
  await cvPanel.locator('.archive button', { hasText: 'Descarregar v1' }).waitFor({ state: 'visible' });
  assert.equal(Buffer.compare(readFileSync(profilePath), profileBefore), 0);
  const afterCv = await apiGet('/api/v1/discovery');
  assert.equal(JSON.stringify(afterCv).includes('Resumo editado apenas para esta vaga.'), false);
  const item202 = afterCv.items.find((item) => item.id === '202');
  assert.equal(item202?.versions.length, 1);
  assert.equal(item202?.versions[0].status, 'approved');
  assert.equal(item202?.versions[0].method, 'local');
  assert.equal(item202?.versions[0].templateVersion, 2);

  await page.reload({ waitUntil: 'networkidle' });
  await showAll(page);
  await waitCardCount(page, 2);
  const cvPanelReloaded = card(page, '202').locator('details.cv-panel');
  assert.match((await cvPanelReloaded.locator('summary').textContent()) ?? '', /Histórico \(1\)/);
  await cvPanelReloaded.locator('summary').click();
  const [savedDownload] = await Promise.all([
    page.waitForEvent('download'),
    cvPanelReloaded.getByRole('button', { name: /Descarregar v1/ }).click(),
  ]);
  const savedBytes = readFileSync(await savedDownload.path());
  assert.equal(savedDownload.suggestedFilename(), 'CV-Cloudflare-202-v1.pdf');
  assert.equal(Buffer.compare(savedBytes, approvedBytes), 0);
  assert.equal(Buffer.compare(readFileSync(profilePath), profileBefore), 0);
  assert.deepEqual(errors, []);
  await context.close();

  // 4. Layout and overflow checks at the four required viewports against the same synthetic data.
  const viewports = [];
  for (const [width, height] of [
    [375, 812],
    [390, 844],
    [768, 1024],
    [1440, 900],
  ]) {
    const layoutContext = await browser.newContext({
      viewport: { width, height },
      extraHTTPHeaders: headers,
    });
    const layoutPage = await layoutContext.newPage();
    const layoutErrors = [];
    watchErrors(layoutPage, layoutErrors);
    await layoutPage.goto(origin + '/', { waitUntil: 'networkidle' });
    await showAll(layoutPage);
    await waitCardCount(layoutPage, 2);
    await card(layoutPage, '201').getByRole('button', { name: 'Editar condições' }).click();
    const manualDialog = layoutPage.locator('dialog');
    await manualDialog.waitFor({ state: 'visible' });
    const dialogBox = await manualDialog.boundingBox();
    const dialogMetrics = await layoutPage.evaluate(() => ({
      viewport: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      dialogOpen: document.querySelector('dialog')?.open ?? false,
    }));
    assert.ok(dialogBox && dialogBox.x >= 0 && dialogBox.x + dialogBox.width <= width + 0.5);
    assert.equal(dialogMetrics.documentWidth, width);
    assert.equal(dialogMetrics.dialogOpen, true);
    await manualDialog.getByRole('button', { name: 'Fechar' }).click();
    await manualDialog.waitFor({ state: 'hidden' });
    const mobileCvPanel = card(layoutPage, '202').locator('details.cv-panel');
    await mobileCvPanel.locator('summary').click();
    await mobileCvPanel.locator('.archive button').first().waitFor({ state: 'visible' });
    const cvMetrics = await layoutPage.evaluate(() => ({
      viewport: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      archiveButtons: document.querySelectorAll('.cv-panel .archive button').length,
    }));
    assert.equal(cvMetrics.documentWidth, width);
    assert.equal(cvMetrics.archiveButtons, 1);
    const tags = {
      manual: (await card(layoutPage, '201').locator('.tag').textContent())?.trim(),
      cv: (await card(layoutPage, '202').locator('.tag').textContent())?.trim(),
    };
    assert.equal(tags.manual, 'Excelente oportunidade');
    assert.equal(tags.cv, 'Excelente oportunidade');
    assert.deepEqual(layoutErrors, []);
    viewports.push({ width, height, ...dialogMetrics, ...cvMetrics, tags });
    await layoutContext.close();
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        manual: {
          notice: manualNotice,
          persistedRole: item201.details.role,
          status: item201.match.status,
          reloaded: true,
        },
        application: { finalState: 'ignored', persisted: true, versions: 1 },
        cv: {
          draftBytes: draftPdf.length,
          approvedBytes: approvedBytes.length,
          savedMatch: true,
          profileUnchanged: true,
          version: item202.versions[0],
        },
        viewports,
      },
      null,
      2,
    ),
  );
} catch (error) {
  console.error(error);
  if (logs.length) console.error(logs.join(''));
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  if (api.exitCode === null && api.signalCode === null) {
    const exited = new Promise((resolveExit) => api.once('exit', resolveExit));
    try {
      api.kill();
    } catch {}
    await Promise.race([exited, delay(5000)]);
  }
  try {
    rmSync(folder, { recursive: true, force: true });
  } catch {}
}
