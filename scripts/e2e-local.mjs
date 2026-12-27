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
      {
        source: 'Cloudflare',
        id: '202',
        details: { ...ideal, skills: ['NODEJS', 'LINUX', 'DOCKER'] },
        published: now,
      },
      {
        source: 'Cloudflare',
        id: '203',
        details: { ...ideal, role: 'LINUX_ADMINISTRATION', skills: ['LINUX', 'DOCKER'] },
        published: now,
      },
      {
        source: 'Cloudflare',
        id: '204',
        details: { ...ideal, skills: ['NODEJS', 'KUBERNETES'], paid: 'no' },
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
  await waitCardCount(page, 4);
  const gapsPanel = page.locator('.skillGapsPanel');
  await gapsPanel.locator('summary').click();
  assert.match((await gapsPanel.locator('summary').textContent()) ?? '', /Lacunas de aprendizagem · 1 tema/);
  const gapsText = (await gapsPanel.textContent()) ?? '';
  assert.match(gapsText, /Agregado de 2 vagas relevantes/);
  assert.match(gapsText, /Estudar e praticar Docker/);
  assert.match(gapsText, /2 vagas \(100%\)/);
  assert.match(gapsText, /Exclusões confirmadas \(não contam como lacunas\): 1 vaga/);
  assert.match(gapsText, /Trabalho não remunerado: 1/);
  assert.equal(gapsText.includes('Kubernetes'), false);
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
  await waitCardCount(page, 4);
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
  await waitCardCount(page, 3);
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
  await waitCardCount(page, 3);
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

  // 3b. Manual application checklist, truthful cover-letter draft and state history.
  const appPanel = card(page, '202').locator('details.application-panel');
  await appPanel.locator('summary').click();
  assert.match((await appPanel.locator('summary').textContent()) ?? '', /Checklist 2\/5/);
  const appPanelText = (await appPanel.textContent()) ?? '';
  assert.match(appPanelText, /CV aprovado para esta vaga/);
  assert.match(appPanelText, /Condições e requisitos compatíveis e confirmados/);
  const reviewedCheckbox = appPanel.getByRole('checkbox', { name: 'Revi o anúncio original e as condições' });
  assert.equal(await reviewedCheckbox.isChecked(), false);
  await reviewedCheckbox.click();
  const appStatus = appPanel.locator('p[role="status"]');
  await appStatus.filter({ hasText: 'Passo marcado.' }).waitFor({ state: 'visible' });
  assert.equal(await reviewedCheckbox.isChecked(), true);
  assert.match((await appPanel.locator('summary').textContent()) ?? '', /Checklist 3\/5/);
  const afterTick = await apiGet('/api/v1/discovery');
  const ticked202 = afterTick.items.find((item) => item.id === '202');
  assert.equal(
    ticked202?.checklist.find((entry) => entry.id === 'listing_reviewed')?.done,
    true,
  );

  await page.reload({ waitUntil: 'networkidle' });
  await showAll(page);
  await waitCardCount(page, 3);
  const appPanelReloaded = card(page, '202').locator('details.application-panel');
  await appPanelReloaded.locator('summary').click();
  assert.equal(
    await appPanelReloaded.getByRole('checkbox', { name: 'Revi o anúncio original e as condições' }).isChecked(),
    true,
  );
  await appPanelReloaded.getByRole('button', { name: 'Gerar rascunho de carta' }).click();
  await appPanelReloaded.locator('.cover-letter textarea').waitFor({ state: 'visible' });
  assert.match((await appPanelReloaded.locator('p[role="status"]').textContent()) ?? '', /Rascunho gerado localmente/);
  const letterSubject = await appPanelReloaded.locator('.cover-letter input').inputValue();
  const letterBody = await appPanelReloaded.locator('.cover-letter textarea').inputValue();
  assert.match(letterSubject, /Desenvolvimento backend/);
  assert.match(letterSubject, /Cloudflare #202/);
  assert.match(letterBody, /Node\.js/);
  assert.match(letterBody, /Example API/);
  assert.match(letterBody, /Example Candidate/);
  assert.equal(letterBody.includes('example@example.org'), false);
  assert.match((await appPanelReloaded.locator('.cover-letter').textContent()) ?? '', /Competências com evidência/);
  await appPanelReloaded.locator('.cover-letter textarea').fill(letterBody + '\n\nLinha revista.');
  const [letterDownload] = await Promise.all([
    page.waitForEvent('download'),
    appPanelReloaded.getByRole('button', { name: 'Descarregar .txt' }).click(),
  ]);
  assert.equal(letterDownload.suggestedFilename(), 'Carta-Cloudflare-202.txt');
  const downloadedLetter = readFileSync(await letterDownload.path(), 'utf8');
  assert.match(downloadedLetter, /Linha revista\./);
  assert.equal(Buffer.compare(readFileSync(profilePath), profileBefore), 0);

  const afterApplication = await apiGet('/api/v1/discovery');
  const item203History = afterApplication.items.find((item) => item.id === '203').stateHistory;
  assert.deepEqual(
    item203History.map((entry) => entry.state),
    ['ignored', 'applied', 'saved'],
  );
  await page.locator('nav button', { hasText: 'Ignoradas' }).click();
  await card(page, '203').waitFor({ state: 'visible' });
  const historyPanel = card(page, '203').locator('details.application-panel');
  await historyPanel.locator('summary').click();
  const historyText = (await historyPanel.locator('.stateHistory').textContent()) ?? '';
  assert.match(historyText, /Ignorada/);
  assert.match(historyText, /Candidatura submetida/);
  assert.match(historyText, /Guardada/);
  await page.locator('nav button', { hasText: 'Novas' }).click();
  await showAll(page);
  await waitCardCount(page, 3);
  const updatedGapsText = (await page.locator('.skillGapsPanel').textContent()) ?? '';
  assert.match(updatedGapsText, /Agregado de 2 vagas relevantes/);
  assert.match(updatedGapsText, /Estudar e praticar Docker/);
  assert.match(updatedGapsText, /1 vaga \(50%\)/);
  assert.equal(updatedGapsText.includes('Kubernetes'), false);

  // 4. Explicit preference history: save, deduplicate, restore through normal rules and persist on reload.
  const preferencesButton = page.locator('header').getByRole('button', { name: 'Preferências' });
  const openPreferences = async () => {
    await preferencesButton.click();
    const preferencesDialog = page.locator('dialog');
    await preferencesDialog.waitFor({ state: 'visible' });
    return preferencesDialog;
  };
  const commuteInput = (preferencesDialog) =>
    preferencesDialog
      .locator('form label')
      .filter({ hasText: /^\s*Viagem até às aulas \(min\)/ })
      .locator('input');
  const historyTexts = async () => {
    const history = await apiGet('/api/v1/discovery/preferences/history');
    return history.items.map((entry) => entry.preferences.commute);
  };

  let preferencesDialog = await openPreferences();
  await preferencesDialog.locator('.preferenceHistory').getByText('Ainda sem versões guardadas.').waitFor();
  await commuteInput(preferencesDialog).fill('25');
  await preferencesDialog.getByRole('button', { name: 'Guardar preferências' }).click();
  await preferencesDialog.waitFor({ state: 'hidden' });
  const preferencesNotice = (await page.locator('article [role="status"]').first().textContent())?.trim();
  assert.equal(preferencesNotice, 'Alterações guardadas.');
  assert.equal((await apiGet('/api/v1/discovery')).preferences.commute, 25);
  assert.deepEqual(await historyTexts(), [25]);

  preferencesDialog = await openPreferences();
  await preferencesDialog.locator('.preferenceHistory li', { hasText: 'Viagem: 25 min' }).waitFor();
  assert.equal(
    await preferencesDialog
      .locator('.preferenceHistory li', { hasText: 'Viagem: 25 min' })
      .getByRole('button', { name: 'Restaurar esta versão' })
      .count(),
    0,
  );
  await commuteInput(preferencesDialog).fill('35');
  await preferencesDialog.getByRole('button', { name: 'Guardar preferências' }).click();
  await preferencesDialog.waitFor({ state: 'hidden' });
  assert.equal((await apiGet('/api/v1/discovery')).preferences.commute, 35);
  assert.deepEqual(await historyTexts(), [35, 25]);

  preferencesDialog = await openPreferences();
  const olderPreference = preferencesDialog.locator('.preferenceHistory li', { hasText: 'Viagem: 25 min' });
  await olderPreference.waitFor();
  await olderPreference.getByRole('button', { name: 'Restaurar esta versão' }).click();
  await preferencesDialog.waitFor({ state: 'hidden' });
  const restoreNotice = (await page.locator('article [role="status"]').first().textContent())?.trim();
  assert.equal(restoreNotice, 'Preferências restauradas.');
  assert.equal((await apiGet('/api/v1/discovery')).preferences.commute, 25);
  assert.deepEqual(await historyTexts(), [25, 35, 25]);
  await page.reload({ waitUntil: 'networkidle' });
  assert.equal((await apiGet('/api/v1/discovery')).preferences.commute, 25);
  assert.equal(Buffer.compare(readFileSync(profilePath), profileBefore), 0);
  assert.deepEqual(errors, []);
  await context.close();

  // 5. Layout and overflow checks at the four required viewports against the same synthetic data.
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
    await waitCardCount(layoutPage, 3);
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
    await layoutPage.locator('header').getByRole('button', { name: 'Preferências' }).click();
    const preferencesDialog = layoutPage.locator('dialog');
    await preferencesDialog.waitFor({ state: 'visible' });
    await preferencesDialog.locator('.preferenceHistory li').first().waitFor();
    const preferencesMetrics = await layoutPage.evaluate(() => {
      const dialog = document.querySelector('dialog');
      return {
        open: dialog?.open ?? false,
        clientWidth: dialog?.clientWidth ?? 0,
        scrollWidth: dialog?.scrollWidth ?? 0,
      };
    });
    const preferencesBox = await preferencesDialog.boundingBox();
    assert.ok(preferencesBox && preferencesBox.x >= 0 && preferencesBox.x + preferencesBox.width <= width + 0.5);
    assert.equal(preferencesMetrics.open, true);
    assert.ok(preferencesMetrics.scrollWidth <= preferencesMetrics.clientWidth + 1);
    await preferencesDialog.getByRole('button', { name: 'Fechar' }).click();
    await preferencesDialog.waitFor({ state: 'hidden' });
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
    const mobileApplicationPanel = card(layoutPage, '202').locator('details.application-panel');
    await mobileApplicationPanel.locator('summary').click();
    await mobileApplicationPanel
      .getByRole('checkbox', { name: 'Revi o anúncio original e as condições' })
      .waitFor({ state: 'visible' });
    const applicationMetrics = await layoutPage.evaluate(() => {
      const target = [...document.querySelectorAll('.card')].find((el) =>
        el.textContent?.includes('Cloudflare #202'),
      );
      return {
        viewport: window.innerWidth,
        documentWidth: document.documentElement.scrollWidth,
        checklistItems: target?.querySelectorAll('.application-panel .checklist li').length ?? 0,
        checklistChecked: target?.querySelectorAll('.application-panel .checklist input:checked').length ?? 0,
      };
    });
    assert.equal(applicationMetrics.documentWidth, width);
    assert.equal(applicationMetrics.checklistItems, 5);
    assert.equal(applicationMetrics.checklistChecked, 1);
    const skillGapsPanel = layoutPage.locator('.skillGapsPanel');
    await skillGapsPanel.locator('summary').click();
    await skillGapsPanel.locator('.skillGapList li').first().waitFor({ state: 'visible' });
    const skillGapMetrics = await layoutPage.evaluate(() => ({
      viewport: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      gapItems: document.querySelectorAll('.skillGapList li').length,
      hardExclusionItems: document.querySelectorAll('.hardExclusionList li').length,
    }));
    assert.equal(skillGapMetrics.documentWidth, width);
    assert.equal(skillGapMetrics.gapItems, 1);
    assert.equal(skillGapMetrics.hardExclusionItems, 1);
    const tags = {
      manual: (await card(layoutPage, '201').locator('.tag').textContent())?.trim(),
      cv: (await card(layoutPage, '202').locator('.tag').textContent())?.trim(),
    };
    assert.equal(tags.manual, 'Excelente oportunidade');
    assert.equal(tags.cv, 'Excelente oportunidade');
    assert.deepEqual(layoutErrors, []);
    viewports.push({
      width,
      height,
      ...dialogMetrics,
      ...preferencesMetrics,
      ...cvMetrics,
      ...applicationMetrics,
      ...skillGapMetrics,
      tags,
    });
    await layoutContext.close();
  }

  // 6. Filters, profile availability editor and manual/alert link import (fresh context, same synthetic data).
  const featureContext = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    extraHTTPHeaders: headers,
  });
  const featurePage = await featureContext.newPage();
  featurePage.setDefaultTimeout(45000);
  const featureErrors = [];
  watchErrors(featurePage, featureErrors);
  await featurePage.goto(origin + '/', { waitUntil: 'networkidle' });
  await waitCardCount(featurePage, 2);
  assert.equal(await card(featurePage, '201').count(), 1);
  assert.equal(await card(featurePage, '202').count(), 1);
  assert.equal(await card(featurePage, '204').count(), 0);

  const evaluationSelect = featurePage.locator('select[aria-label="Avaliação"]');
  const experienceSelect = featurePage.locator('select[aria-label="Experiência exigida"]');
  const roleSelect = featurePage.locator('#role-filter');
  const searchInput = featurePage.locator('input[aria-label="Filtrar"]');

  await evaluationSelect.selectOption('excluded');
  await waitCardCount(featurePage, 1);
  assert.equal(await card(featurePage, '204').count(), 1);
  assert.match((await card(featurePage, '204').locator('.tag').textContent()) ?? '', /Incompatível/);
  assert.match((await featurePage.locator('.filterHelp').textContent()) ?? '', /Excluídas \/ incompatíveis/);

  await evaluationSelect.selectOption('all');
  await roleSelect.selectOption('preferred');
  await waitCardCount(featurePage, 3);
  await roleSelect.selectOption('unknown');
  await waitCardCount(featurePage, 0);
  assert.match((await featurePage.locator('.empty').textContent()) ?? '', /Sem vagas nesta seleção/);
  await roleSelect.selectOption('preferred');
  await waitCardCount(featurePage, 3);

  await searchInput.fill('docker remoto');
  await waitCardCount(featurePage, 1);
  assert.equal(await card(featurePage, '202').count(), 1);
  await searchInput.fill('');
  await waitCardCount(featurePage, 3);

  await experienceSelect.selectOption('above');
  await waitCardCount(featurePage, 0);
  assert.match((await featurePage.locator('.empty').textContent()) ?? '', /Sem vagas nesta seleção/);
  await experienceSelect.selectOption('any');
  await waitCardCount(featurePage, 3);
  await showAll(featurePage);
  await waitCardCount(featurePage, 3);

  // 6a. Profile availability editor persists to profile.json without altering matching.
  const discoveryBeforeProfile = await apiGet('/api/v1/discovery');
  await featurePage.locator('header').getByRole('button', { name: 'O meu CV' }).click();
  const cvDialog = featurePage.locator('dialog');
  await cvDialog.locator('form.resume-form').waitFor({ state: 'visible' });
  await featurePage.waitForFunction(() =>
    [...document.querySelectorAll('dialog form.resume-form label')].some(
      (label) =>
        label.textContent?.trim().startsWith('Nome completo') &&
        label.querySelector('input')?.value === 'Example Candidate',
    ),
  );
  await cvDialog
    .locator('label')
    .filter({ hasText: 'Nome a mostrar no CV' })
    .locator('input')
    .fill('E2E Display Name');
  await cvDialog.getByRole('button', { name: '+ Adicionar intervalo' }).click();
  const availabilityRow = cvDialog
    .locator('.row')
    .filter({ has: featurePage.locator('input[type="date"]') })
    .last();
  const availabilityDates = availabilityRow.locator('input[type="date"]');
  await availabilityDates.nth(0).fill('2026-01-01');
  await availabilityDates.nth(1).fill('2030-12-31');
  await availabilityRow.locator('select').selectOption('available');
  await availabilityRow.getByPlaceholder('Ex.: aulas, part-time, férias').fill('Teste sintético');
  const todayStatus = cvDialog.locator('p.hint[role="status"]');
  await featurePage.waitForFunction(() =>
    document.querySelector('dialog p.hint[role="status"]')?.textContent?.includes('Disponível'),
  );
  assert.match((await todayStatus.textContent()) ?? '', /Hoje \(\d{4}-\d{2}-\d{2}\): Disponível — Teste sintético\./);
  await cvDialog.getByRole('button', { name: 'Guardar perfil de CV' }).click();
  await cvDialog.waitFor({ state: 'hidden' });
  const profileNotice = (await featurePage.locator('article [role="status"]').first().textContent())?.trim();
  assert.equal(profileNotice, 'Perfil guardado. Já podes gerar o CV em cada vaga.');
  const savedProfile = JSON.parse(readFileSync(profilePath, 'utf8'));
  assert.equal(savedProfile.personal.fullName, 'Example Candidate');
  assert.equal(savedProfile.personal.displayName, 'E2E Display Name');
  assert.equal(savedProfile.skills.length, 2);
  assert.equal(savedProfile.projects.length, 1);
  assert.equal(savedProfile.personal.availabilityRanges.length, 1);
  const savedRange = savedProfile.personal.availabilityRanges[0];
  assert.equal(typeof savedRange.id, 'string');
  assert.ok(savedRange.id.length > 0);
  assert.deepEqual(
    { start: savedRange.start, end: savedRange.end, kind: savedRange.kind, note: savedRange.note },
    { start: '2026-01-01', end: '2030-12-31', kind: 'available', note: 'Teste sintético' },
  );
  const discoveryAfterProfile = await apiGet('/api/v1/discovery');
  assert.deepEqual(
    discoveryAfterProfile.items.map(({ source, id, match }) => ({
      source,
      id,
      status: match.status,
      score: match.score,
    })),
    discoveryBeforeProfile.items.map(({ source, id, match }) => ({
      source,
      id,
      status: match.status,
      score: match.score,
    })),
  );
  assert.deepEqual(discoveryAfterProfile.preferences, discoveryBeforeProfile.preferences);

  await featurePage.reload({ waitUntil: 'networkidle' });
  await featurePage.locator('header').getByRole('button', { name: 'O meu CV' }).click();
  const reloadedDialog = featurePage.locator('dialog');
  await reloadedDialog.locator('form.resume-form').waitFor({ state: 'visible' });
  await featurePage.waitForFunction(() => {
    const row = document.querySelector('dialog form.resume-form .row');
    return row?.querySelector('input[type="date"]')?.value === '2026-01-01';
  });
  const reloadedRow = reloadedDialog
    .locator('.row')
    .filter({ has: featurePage.locator('input[type="date"]') })
    .last();
  assert.equal(await reloadedRow.locator('input[type="date"]').nth(0).inputValue(), '2026-01-01');
  assert.equal(await reloadedRow.locator('input[type="date"]').nth(1).inputValue(), '2030-12-31');
  assert.equal(
    await reloadedDialog.locator('label').filter({ hasText: 'Nome a mostrar no CV' }).locator('input').inputValue(),
    'E2E Display Name',
  );
  assert.equal(
    await reloadedRow.getByPlaceholder('Ex.: aulas, part-time, férias').inputValue(),
    'Teste sintético',
  );
  await reloadedDialog.getByRole('button', { name: 'Fechar' }).click();
  await reloadedDialog.waitFor({ state: 'hidden' });

  // 6b. Manual Himalayas link and synthetic .eml alert import (no network fetch).
  const discoveryBeforeImport = await apiGet('/api/v1/discovery');
  await featurePage.getByRole('button', { name: '+ Adicionar' }).click();
  const importDialog = featurePage.locator('dialog');
  await importDialog.getByRole('heading', { name: 'Adicionar vagas' }).waitFor({ state: 'visible' });
  const linksTextarea = importDialog.locator('textarea');
  await linksTextarea.fill('https://example.org/jobs/123');
  await importDialog.getByRole('alert').filter({ hasText: 'Nenhum link suportado' }).waitFor();
  assert.equal(
    await importDialog.getByRole('button', { name: 'Adicionar vagas (0/100)' }).isDisabled(),
    true,
  );
  await linksTextarea.fill(
    'https://himalayas.app/companies/example-co/jobs/junior-backend-developer?utm_source=api',
  );
  await importDialog.locator('details summary', { hasText: 'Links reconhecidos (1)' }).waitFor();
  const alertPath = join(folder, 'synthetic-alert.eml');
  writeFileSync(
    alertPath,
    [
      'From: alerts@example.org',
      'To: candidate@example.org',
      'Subject: Synthetic job alert',
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=utf-8',
      '',
      'https://www.linkedin.com/jobs/view/1234567890/',
      '',
    ].join('\n'),
  );
  await importDialog.locator('input[type="file"]').setInputFiles(alertPath);
  await featurePage.waitForFunction(() => {
    const value = document.querySelector('dialog textarea')?.value ?? '';
    return value.includes('https://www.linkedin.com/jobs/view/1234567890');
  });
  const importDetails = importDialog.locator('details');
  assert.match((await importDetails.locator('summary').textContent()) ?? '', /Links reconhecidos \(2\)/);
  const recognizedText = (await importDetails.textContent()) ?? '';
  assert.match(recognizedText, /Himalayas #example-co\/junior-backend-developer/);
  assert.match(recognizedText, /LinkedIn #1234567890/);
  await importDialog.getByRole('button', { name: 'Adicionar vagas (2/100)' }).click();
  await importDialog.waitFor({ state: 'hidden' });
  const importNotice = (await featurePage.locator('article [role="status"]').first().textContent())?.trim();
  assert.equal(importNotice, '2 novas vagas adicionadas. Ligações repetidas foram ignoradas.');
  await waitCardCount(featurePage, 5);
  const himalayasCard = featurePage
    .locator('.card')
    .filter({ hasText: 'Himalayas #example-co/junior-backend-developer' });
  await himalayasCard.waitFor({ state: 'visible' });
  assert.match((await himalayasCard.textContent()) ?? '', /Incompleta/);
  assert.equal(
    await himalayasCard.getByRole('link', { name: /Abrir candidatura/ }).getAttribute('href'),
    'https://himalayas.app/companies/example-co/jobs/junior-backend-developer',
  );
  const linkedinCard = featurePage.locator('.card').filter({ hasText: 'LinkedIn #1234567890' });
  await linkedinCard.waitFor({ state: 'visible' });
  assert.equal(
    await linkedinCard.getByRole('link', { name: /Abrir candidatura/ }).getAttribute('href'),
    'https://www.linkedin.com/jobs/view/1234567890/',
  );
  const discoveryAfterImport = await apiGet('/api/v1/discovery');
  assert.equal(discoveryAfterImport.items.length, discoveryBeforeImport.items.length + 2);
  const himalayasItem = discoveryAfterImport.items.find(
    (item) => item.source === 'Himalayas' && item.id === 'example-co/junior-backend-developer',
  );
  assert.equal(
    himalayasItem?.applicationUrl,
    'https://himalayas.app/companies/example-co/jobs/junior-backend-developer',
  );
  assert.equal(himalayasItem?.state, 'new');
  assert.equal(himalayasItem?.match.status, 'incomplete');
  const linkedinItem = discoveryAfterImport.items.find(
    (item) => item.source === 'LinkedIn' && item.id === '1234567890',
  );
  assert.equal(linkedinItem?.state, 'new');
  assert.equal(linkedinItem?.applicationUrl, 'https://www.linkedin.com/jobs/view/1234567890/');

  // Duplicate link import is ignored and leaves stored items/cards unchanged.
  await featurePage.getByRole('button', { name: '+ Adicionar' }).click();
  await importDialog.getByRole('heading', { name: 'Adicionar vagas' }).waitFor({ state: 'visible' });
  await linksTextarea.fill('https://himalayas.app/companies/example-co/jobs/junior-backend-developer');
  await importDialog.locator('details summary', { hasText: 'Links reconhecidos (1)' }).waitFor();
  await importDialog.getByRole('button', { name: 'Adicionar vagas (1/100)' }).click();
  await importDialog.waitFor({ state: 'hidden' });
  const duplicateNotice = (await featurePage.locator('article [role="status"]').first().textContent())?.trim();
  assert.equal(duplicateNotice, '0 novas vagas adicionadas. Ligações repetidas foram ignoradas.');
  await waitCardCount(featurePage, 5);
  assert.equal((await apiGet('/api/v1/discovery')).items.length, discoveryAfterImport.items.length);
  assert.deepEqual(featureErrors, []);
  await featureContext.close();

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
        application: {
          finalState: 'ignored',
          persisted: true,
          versions: 1,
          checklistPersisted: true,
          stateHistory: item203History.map((entry) => entry.state),
          coverLetter: {
            subject: letterSubject,
            downloaded: true,
            profileUnchanged: true,
          },
        },
        skillGaps: {
          afterIgnore: afterApplication.skillGaps.learnable[0],
          hardExclusions: afterApplication.skillGaps.hardExclusions.opportunities,
          computed: afterApplication.skillGaps.considered,
        },
        preferences: {
          notice: preferencesNotice,
          restoreNotice,
          history: await historyTexts(),
          currentCommute: 25,
          persisted: true,
        },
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
