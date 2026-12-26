import { Resume } from './Resume.tsx';
import { Cv } from './Cv.tsx';
import { Application } from './Application.tsx';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { filterOpportunities, matchGuidance, portals, rankOpportunity, type EvaluationFilter, type ExperienceFilter } from './search.ts';
import {
  canAnalyse,
  defaults,
  ROLES,
  link,
  states,
  type HardExclusionCategory,
  type Inbox,
  type Opportunity,
  type State,
} from '@jobfinder/shared';
import { describeHealth, fetchHealth, type HealthView } from './health.ts';
import { Profile, ImportLinks, Edit, experienceSummary, label } from './forms.tsx';

const REFRESH_MS = 30000;
const names = { new: 'Novas', saved: 'Guardadas', applied: 'Candidaturas', ignored: 'Ignoradas' };
const statuses = {
  excluded: 'Incompatível',
  incomplete: 'Incompleta',
  review_required: 'Informação por confirmar',
  recommended: 'Excelente oportunidade',
  good_match: 'Boa oportunidade',
  stretch: 'Oportunidade de progressão',
  not_recommended: 'Vale a pena tentar',
};
const date = (t: number) =>
  new Date(t).toLocaleDateString('pt-PT', { day: 'numeric', month: 'short', timeZone: 'Europe/Lisbon' });

type AnalysisStatus = NonNullable<Opportunity['analysis']>['status'];
const evaluationOptions: ReadonlyArray<{
  value: EvaluationFilter;
  label: string;
  group: 'main' | 'explore';
}> = [
  { value: 'for_me', label: 'Para mim', group: 'main' },
  { value: 'best', label: 'Melhores correspondências', group: 'main' },
  { value: 'all', label: 'Todas as vagas (inclui encerradas)', group: 'main' },
  { value: 'today', label: 'Publicadas hoje', group: 'main' },
  { value: 'closed', label: 'Encerradas', group: 'main' },
  { value: 'pdf', label: 'Com CV guardado', group: 'main' },
  { value: 'growth', label: 'Progressão (exigem mais anos)', group: 'explore' },
  { value: 'promising', label: 'Promissoras · requisitos por confirmar', group: 'explore' },
  { value: 'needs_confirmation', label: 'Requisitos por confirmar', group: 'explore' },
  { value: 'incomplete', label: 'Informação incompleta', group: 'explore' },
  { value: 'excluded', label: 'Excluídas / incompatíveis', group: 'explore' },
  { value: 'pending_analysis', label: 'Análise de descrição pendente', group: 'explore' },
  { value: 'recommended', label: 'Só excelentes oportunidades', group: 'explore' },
  { value: 'good_match', label: 'Só boas oportunidades', group: 'explore' },
  { value: 'not_recommended', label: 'Vale a pena tentar', group: 'explore' },
];
const evaluationLabels = Object.fromEntries(
  evaluationOptions.map(({ value, label: text }) => [value, text]),
) as Record<EvaluationFilter, string>;
const evaluationHelp: Record<EvaluationFilter, string> = {
  for_me: 'Reúne as melhores correspondências confirmadas e vagas tecnicamente alinhadas que merecem confirmação. As promissoras continuam identificadas como informação por confirmar.',
  best: 'Apenas vagas recomendadas ou boas para o teu perfil e anos de experiência; progressão, requisitos por confirmar, incompletas e excluídas ficam nos outros filtros.',
  promising: 'Vagas numa das tuas áreas com evidência técnica relevante, mas com elegibilidade ainda por confirmar. Não são recomendações confirmadas.',
  all: 'Todas as vagas da lista, incluindo encerradas, incompletas e excluídas.',
  today: 'Vagas publicadas ou adicionadas hoje (hora de Lisboa), excluindo encerradas.',
  closed: 'Vagas marcadas como encerradas.',
  pdf: 'Vagas com uma versão de CV guardada.',
  growth:
    'Vagas cujo requisito obrigatório exige mais anos do que os indicados no perfil (e menos de 4 anos), fora das melhores correspondências.',
  needs_confirmation:
    'Vagas com requisitos ou dados por confirmar, incluindo experiência por confirmar e análise manual.',
  incomplete: 'Vagas com informação incompleta ou análise da descrição apenas parcial.',
  excluded:
    'Vagas excluídas por um requisito obrigatório, como 4+ anos de experiência ou horário incompatível.',
  pending_analysis: 'Vagas cuja descrição ainda está na fila de análise.',
  recommended: 'Vagas com pontuação recomendada (85 ou mais).',
  good_match: 'Vagas com boa correspondência (65 a 84).',
  not_recommended: 'Vagas avaliadas abaixo de 65 pontos.',
};
const experienceLabels: Record<ExperienceFilter, string> = {
  any: 'Qualquer experiência',
  within: 'Dentro dos meus anos',
  above: 'Acima dos meus anos',
  four_plus: 'Exige 4+ anos',
  unknown: 'Por confirmar / não analisada',
};
function experienceHelp(filter: ExperienceFilter, years: number): string {
  const unit = years === 1 ? 'ano' : 'anos';
  switch (filter) {
    case 'any':
      return 'Sem filtro adicional de experiência exigida.';
    case 'within':
      return `Mostra vagas sem requisito obrigatório identificado ou com exigência obrigatória até ${years} ${unit}. Experiência preferida ou opcional não conta como obrigatória; requisitos por confirmar ficam no filtro «Por confirmar / não analisada».`;
    case 'above':
      return `Mostra vagas cujo requisito obrigatório excede os ${years} ${unit} do perfil; nunca são misturadas nas «Melhores correspondências».`;
    case 'four_plus':
      return 'Mostra vagas que exigem 4 ou mais anos de experiência obrigatória; ficam fora das «Melhores correspondências».';
    case 'unknown':
      return 'Mostra vagas com anos exigidos ainda não analisados ou por confirmar; não são tratados como requisito obrigatório.';
  }
  return '';
}
const analysisStatusLabels: Record<AnalysisStatus, string> = {
  pending: 'Na fila de análise',
  processing: 'A analisar',
  analysed: 'Analisada',
  partial: 'Análise parcial',
  failed: 'Falhou',
  unavailable: 'Indisponível nesta fonte',
  retry_scheduled: 'Nova tentativa agendada',
  manual_review: 'Confirmação manual necessária',
};
const failureLabels: Record<string, string> = {
  unsupported_source: 'fonte não suportada',
  provider_not_found: 'anúncio não encontrado no fornecedor',
  provider_forbidden: 'acesso recusado pelo fornecedor',
  provider_rate_limited: 'limite de pedidos do fornecedor atingido',
  provider_unavailable: 'fornecedor indisponível',
  invalid_response: 'resposta inválida do fornecedor',
  empty_description: 'descrição vazia',
  description_too_short: 'descrição curta; confirma os requisitos',
  retry_exhausted: 'tentativas esgotadas',
};
const eligibilityLabels: Record<Opportunity['match']['eligibility'], string> = {
  eligible: 'elegível sem exclusão',
  stretch: 'progressão',
  excluded: 'excluída',
  unknown: 'elegibilidade por confirmar',
};
const exclusionCategoryLabels: Record<HardExclusionCategory, string> = {
  SENIORITY: 'Senioridade ou liderança',
  EXPERIENCE: 'Experiência obrigatória ≥ 4 anos',
  UNPAID: 'Trabalho não remunerado',
  PAY: 'Abaixo do mínimo confirmado',
  SCHEDULE: 'Turnos, noites ou prevenção obrigatória',
  WORK_MODEL: 'Regime fora das preferências',
  LOCATION: 'Localização ou Portugal não permitidos',
  FINALISTS: 'Não admite finalistas',
  OTHER: 'Outra incompatibilidade',
};
function Dialog({ close, children }: { close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog ref={ref} onCancel={close} aria-label="Editar">
      <button className="close" aria-label="Fechar" onClick={close}>
        ×
      </button>
      {children}
    </dialog>
  );
}
function Arrow() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M3 13L13 3M3 3H13V13"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
function Landscape() {
  return (
    <svg className="land" viewBox="0 0 420 146" aria-hidden="true">
      <circle cx="278" cy="72" r="52" fill="#ffb571" />
      <path fill="#bacad0" d="M0 146L130 74 168 84 235 44 345 112 420 55V146Z" />
      <path fill="#7fa7a7" d="M55 146L174 72 218 100 252 92 331 58 420 91V146Z" />
      <path fill="#366661" d="M90 146L188 97 245 118 355 78 420 99V146Z" />
      <path fill="#183d3b" d="M174 146Q255 94 322 120L420 87V146Z" />
      <path stroke="#f8d5a5" fill="none" strokeWidth="3" d="M250 146Q300 134 268 126T295 107" />
      <path
        stroke="#234547"
        strokeWidth="2"
        fill="none"
        d="M122 42q6 -1 9 5q1 -6 8 -8M148 30q5 -1 7 3q2 -5 7 -5"
      />
    </svg>
  );
}

async function request(path = '', method = 'GET', body?: unknown) {
  const res = await fetch('/api/v1/discovery' + path, {
    method,
    signal: AbortSignal.timeout(30000),
    ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  if (!res.ok)
    throw new Error(
      res.status === 409
        ? 'Já existe uma pesquisa em curso.'
        : 'Não foi possível concluir o pedido. Verifica a ligação e os dados.',
    );
  return res.json();
}
export function App() {
  const [box, setBox] = useState<Inbox>();
  const [tab, select] = useState<State>('new');
  const [filter, choose] = useState<EvaluationFilter>('for_me');
  const [experience, setExperience] = useState<ExperienceFilter>('any');
  const [role, setRole] = useState('preferred');
  const [query, search] = useState('');
  const [panel, show] = useState<'resume' | 'profile' | 'links' | Opportunity | null>(null);
  const [busy, wait] = useState(false);
  const [notice, tell] = useState('');
  const [error, warn] = useState('');
  const [showReport, setShowReport] = useState(false);
  const [count, limit] = useState(12);
  useEffect(() => {
    let live = true;
    const refresh = async () => {
      try {
        const data = await request();
        if (live) {
          setBox(data);
          warn('');
        }
      } catch {
        if (live) warn('Sem ligação ao servidor. A tentar novamente…');
      }
    };
    void refresh();
    const id = setInterval(refresh, REFRESH_MS);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, []);
  async function refreshBox() {
    try {
      setBox(await request());
      warn('');
    } catch {
      warn('Sem ligação ao servidor. A tentar novamente…');
    }
  }
  async function act(path: string, method: string, body?: unknown) {
    if (busy) return;
    wait(true);
    warn('');
    tell('');
    try {
      const result = await request(path, method, body);
      setBox(await request());
      if (path === '/links') {
        select('new');
        setRole('all');
        choose('all');
        setExperience('any');
        search('');
        limit(12);
      }
      tell(
        path === '/links'
          ? result.added + ' novas vagas adicionadas. Ligações repetidas foram ignoradas.'
          : path === '/search'
            ? `${result.added} novas vagas; ${result.existing ?? result.duplicate ?? 0} já existiam.`
            : path === '/analyse-pending'
              ? `${result.processed} analisadas; ${result.remaining} ainda pendentes.`
              : path === '/reanalyse-incomplete'
                ? `${result.queued} vagas incompletas ou desatualizadas colocadas na fila.`
                : path === '/retry-failed'
                  ? `${result.queued} análises falhadas colocadas novamente na fila.`
                  : path === '/analyse-item'
                    ? result.processed === 0
                      ? 'Vaga colocada na fila de análise. O worker irá processá-la.'
                      : result.analysed > 0
                        ? 'Descrição analisada. Confirma os dados em «Editar condições».'
                        : result.partial > 0
                          ? 'Análise parcial. Confirma os dados em «Editar condições».'
                          : 'Não foi possível analisar a descrição agora. A vaga ficou na fila para nova tentativa.'
                    : path === '/preferences/restore'
                      ? 'Preferências restauradas.'
                      : 'Alterações guardadas.',
      );
      show(null);
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Erro de ligação.');
    } finally {
      wait(false);
    }
  }
  const all = box?.items ?? [];
  const ref = (o: Opportunity) => ({ source: o.source, id: o.id });
  const change = (o: Opportunity, state: State) => act('/item', 'PATCH', { ref: ref(o), state });
  const preferences = box?.preferences ?? defaults;
  const sources = portals(role, preferences);
  const now = Date.now();
  const rows = filterOpportunities(
    all,
    { state: tab, evaluation: filter, experience, role, query },
    preferences,
    label,
    now,
  ).sort(
    (a, b) =>
      rankOpportunity(b, preferences) - rankOpportunity(a, preferences) ||
      (b.published ?? b.added) - (a.published ?? a.added),
  );
  const report = box?.report;
  return (
    <main>
      <header>
        <strong>
          <span>
            <Arrow />
          </span>{' '}
          JobFinder
        </strong>
        <div className="buttons">
          <button className="plain" disabled={busy} onClick={() => show('resume')}>
            O meu CV
          </button>
          <button className="plain" disabled={!box || busy} onClick={() => show('profile')}>
            Preferências
          </button>
        </div>
      </header>
      <section className="hero">
        <Landscape />
        <div>
          <small>PORTUGAL &nbsp; / &nbsp; EMPREGO EM TI</small>
          <h1>Para mim</h1>
          {box && (
            <>
              <p className="dailySummary">
                Hoje: {box.review.newToday} novas · {box.review.confirmed} confirmadas ({box.review.recommended} excelentes ·{' '}
                {box.review.goodMatch} boas) · {box.review.reviewRequired} por confirmar · {box.review.promising} promissoras
              </p>
              <p className="reviewFlags">
                Análises:{' '}
                <b className={box.review.staleAnalyses > 0 ? 'warn' : undefined}>{box.review.staleAnalyses} desatualizadas</b> ·{' '}
                {box.review.queue.total} na fila · {box.review.failedAnalyses} falhadas
              </p>
            </>
          )}
          <div className="buttons">
            <button disabled={!box || busy} onClick={() => act('/search', 'POST')}>
              {busy ? 'A processar…' : 'Pesquisar vagas'}
            </button>
            <button className="plain" disabled={!box || busy} onClick={() => show('links')}>
              + Adicionar
            </button>
          </div>
        </div>
      </section>
      <div className="layout">
        <aside>
          <nav>
            {states.map((t) => (
              <button
                key={t}
                aria-pressed={t === tab}
                onClick={() => {
                  select(t);
                  setRole(t === 'new' ? 'preferred' : 'all');
                  choose(t === 'new' ? 'for_me' : 'all');
                  setExperience('any');
                  limit(12);
                  search('');
                }}
              >
                {names[t]}{' '}
                <b>{all.filter((o) => o.state === t && (t !== 'new' || o.match.status !== 'excluded')).length}</b>
              </button>
            ))}
          </nav>
          <section>
            <small>PESQUISA PÚBLICA</small>
            <p>14 boards oficiais, mais fontes remotas de vários empregadores</p>
            <a href="https://himalayas.app" target="_blank" rel="noreferrer">
              Remoto via Himalayas <Arrow />
            </a>
            <p>
              Vagas remotas com dados fornecidos pela Himalayas (himalayas.app). Atualização no máximo uma vez por
              dia; anúncios expirados ou encerrados deixam de estar ativos.
            </p>
            <a href="https://jobicy.com" target="_blank" rel="noreferrer">
              Remoto via Jobicy <Arrow />
            </a>
            <p>Atualização da Jobicy no máximo uma vez por hora.</p>
            <p>
              {report
                ? 'Última pesquisa · ' +
                  date(report.at) +
                  ' às ' +
                  new Date(report.at).toLocaleTimeString('pt-PT', {
                    timeZone: 'Europe/Lisbon',
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : 'Ainda sem pesquisas'}
            </p>
            {report && (
              <p>
                Fontes: {report.successful ?? 0}/{report.attempted ?? 0} ·{' '}
                {report.added} novas · {report.existing ?? report.duplicate ?? 0} existentes
              </p>
            )}
            {report?.failed.length ? <p className="bad">Falha em {report.failed.join(', ')}</p> : null}
            <p>
              Descrições · {box?.analysis.analysed ?? 0} completas · {box?.analysis.partial ?? 0} parciais ·{' '}
              {box?.analysis.pending ?? 0} pendentes · {box?.analysis.retryScheduled ?? 0} a repetir ·{' '}
              {box?.analysis.failed ?? 0} falhadas · {box?.analysis.unavailable ?? 0} indisponíveis ·{' '}
              {box?.review.staleAnalyses ?? 0} desatualizadas
            </p>
            {box && box.review.staleAnalyses > 0 && (
              <p className="warn">
                {box.review.staleAnalyses}{' '}
                {box.review.staleAnalyses === 1 ? 'análise desatualizada' : 'análises desatualizadas'} — usa
                «Reanalisar incompletas ou desatualizadas» para atualizar.
              </p>
            )}
            {box?.feedback.active && (
              <p className="feedbackInfo">
                Feedback: {box.feedback.positive} guardadas/candidaturas · {box.feedback.negative} ignoradas — ajusta
                só a ordem das vagas novas; nunca altera exclusões nem pontuações.
              </p>
            )}
            <p>
              {box?.preferences.daily
                ? `Próxima pesquisa · ${box.nextDiscoveryAt ? date(box.nextDiscoveryAt) + ' às ' + new Date(box.nextDiscoveryAt).toLocaleTimeString('pt-PT', { timeZone: 'Europe/Lisbon', hour: '2-digit', minute: '2-digit' }) : box.preferences.dailyTime ?? '07:00'} · Lisboa`
                : 'Pesquisa manual'}
            </p>
            <p>
              Em cada vaga, «Analisar descrição» corre a análise local na fila persistente e guarda apenas códigos
              controlados; a descrição original não é guardada. Em «Editar condições», «Avaliar com IA» é opcional e só
              envia dados quando o escolhes.
            </p>
            <div className="buttons">
              <button className="plain" disabled={busy || !box?.analysis.pending} onClick={() => act('/analyse-pending', 'POST')}>
                Analisar vagas pendentes
              </button>
              <button className="plain" disabled={busy} onClick={() => act('/reanalyse-incomplete', 'POST')}>
                Reanalisar incompletas ou desatualizadas
              </button>
              <button className="plain" disabled={busy || !box?.analysis.failed} onClick={() => act('/retry-failed', 'POST')}>
                Repetir falhadas
              </button>
              <button className="plain" aria-expanded={showReport} onClick={() => setShowReport(!showReport)}>
                {showReport ? 'Ocultar relatório' : 'Ver relatório'}
              </button>
            </div>
            {showReport && (
              <div className="analysisReport">
                <h3>Revisão diária</h3>
                <p>
                  Novas ativas: {box?.review.activeNew ?? 0} · Hoje: {box?.review.newToday ?? 0}
                </p>
                <p>
                  Confirmadas: {box?.review.confirmed ?? 0} ({box?.review.recommended ?? 0} excelentes ·{' '}
                  {box?.review.goodMatch ?? 0} boas) · Por confirmar: {box?.review.reviewRequired ?? 0} · Incompletas:{' '}
                  {box?.review.incomplete ?? 0}
                </p>
                <p>
                  Promissoras: {box?.review.promising ?? 0} · Análises desatualizadas:{' '}
                  {box?.review.staleAnalyses ?? 0} · Fila: {box?.review.queue.total ?? 0} ({box?.review.queue.pending ?? 0}{' '}
                  pendentes · {box?.review.queue.processing ?? 0} em análise · {box?.review.queue.retryScheduled ?? 0} a
                  repetir)
                </p>
                <p>
                  Falhadas: {box?.review.failedAnalyses ?? 0} · Indisponíveis: {box?.review.unavailableAnalyses ?? 0} ·{' '}
                  Confirmação manual: {box?.review.manualReview ?? 0}
                </p>
                <p>
                  Feedback: {box?.feedback.positive ?? 0} guardadas/candidaturas · {box?.feedback.negative ?? 0}{' '}
                  ignoradas — guardar, candidatar ou ignorar vagas ajusta só a ordem das novas vagas; nunca altera
                  exclusões, lacunas ou pontuações.
                </p>
                <h3>Última pesquisa</h3>
                <p>Recebidas: {report?.received ?? 0} · Novas: {report?.added ?? 0} · Já existentes: {report?.existing ?? 0}</p>
                <p>Fontes tentadas: {report?.sourcesAttempted?.join(', ') || 'Ainda sem pesquisa'}</p>
                <p>Fontes com sucesso: {report?.sourcesSuccessful?.join(', ') || '—'}</p>
                <p>
                  Fila: {box?.analysis.pending} pendentes · {box?.analysis.processing} em análise ·{' '}
                  {box?.analysis.retryScheduled} a repetir · {box?.analysis.analysed} analisadas ·{' '}
                  {box?.analysis.partial} parciais ·{' '}
                  {box?.analysis.failed} falhadas · {box?.analysis.unavailable} indisponíveis ·{' '}
                  {box?.analysis.manualReview} confirmação manual
                </p>
              </div>
            )}
          </section>
          <section className="skillGapsSection">
            <small>PLANO DE APRENDIZAGEM</small>
            {box ? (
              <details className="skillGapsPanel">
                <summary>
                  Lacunas de aprendizagem · {box.skillGaps.learnable.length}{' '}
                  {box.skillGaps.learnable.length === 1 ? 'tema' : 'temas'}
                </summary>
                <p>
                  Agregado de {box.skillGaps.considered}{' '}
                  {box.skillGaps.considered === 1 ? 'vaga relevante' : 'vagas relevantes'} (funções preferidas, não
                  encerradas, não ignoradas e sem exclusão confirmada). Só sugere temas de estudo; não é
                  garantia de emprego e não altera pontuações nem exclusões.
                </p>
                {!box.skillGaps.profileAvailable ? (
                  <p className="hint">
                    Guarda o perfil aprovado em «O meu CV» para calcular lacunas face à tua evidência.
                  </p>
                ) : box.skillGaps.learnable.length === 0 ? (
                  <p className="hint">Sem competências em falta nas vagas relevantes atuais.</p>
                ) : (
                  <ol className="skillGapList">
                    {box.skillGaps.learnable.map((gap) => (
                      <li key={gap.skill}>
                        <b>{gap.topic}</b>
                        <span>
                          {' '}
                          — {gap.opportunities} {gap.opportunities === 1 ? 'vaga' : 'vagas'} ({gap.share}%)
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
                {box.skillGaps.hardExclusions.opportunities > 0 && (
                  <>
                    <p className="hardExclusions">
                      Exclusões confirmadas (não contam como lacunas):{' '}
                      {box.skillGaps.hardExclusions.opportunities}{' '}
                      {box.skillGaps.hardExclusions.opportunities === 1 ? 'vaga' : 'vagas'}
                    </p>
                    <ul className="hardExclusionList">
                      {box.skillGaps.hardExclusions.categories.map((entry) => (
                        <li key={entry.category}>
                          {exclusionCategoryLabels[entry.category]}: {entry.opportunities}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                <p className="hint">
                  Cálculo local e agregado a partir de códigos controlados; não inclui títulos, descrições nem dados
                  pessoais.
                </p>
              </details>
            ) : (
              <p>A carregar lacunas…</p>
            )}
          </section>
          <section>
            <small>PROCURAR NOS PORTAIS</small>
            <p>Escolhe uma função específica para a procurar nos três portais.</p>
            {sources.map(([s, u]) => (
              <a target="_blank" rel="noreferrer" key={s} href={u}>
                {s}{' '}
                <span>
                  <Arrow />
                </span>
              </a>
            ))}
            <p>Adiciona os links ou um alerta por email em “+ Adicionar”.</p>
          </section>
        </aside>
        <article>
          <div className="roleFilter">
            <label htmlFor="role-filter">Função</label>
            <select
              id="role-filter"
              value={role}
              onChange={(e) => {
                setRole(e.target.value);
                limit(12);
              }}
            >
              <option value="preferred">As minhas áreas</option>
              <option value="all">Todas as funções</option>
              <option value="unknown">Função por confirmar</option>
              <optgroup label="Preferências">
                {preferences.roles.map((r) => (
                  <option key={r} value={r}>
                    {label(r)}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Outras funções">
                {ROLES.filter((r) => !preferences.roles.includes(r)).map((r) => (
                  <option key={r} value={r}>
                    {label(r)}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>
          <div className="filters">
            <input
              type="search"
              aria-label="Filtrar"
              placeholder="Ex. Linux júnior, Lisboa…"
              value={query}
              onChange={(e) => {
                search(e.target.value);
                limit(12);
              }}
            />
            <select
              aria-label="Avaliação"
              title={evaluationHelp[filter]}
              value={filter}
              onChange={(e) => {
                const value = e.target.value as EvaluationFilter;
                choose(value);
                if (value === 'pdf') setRole('all');
                limit(12);
              }}
            >
              <optgroup label="Em destaque">
                {evaluationOptions
                  .filter(({ group }) => group === 'main')
                  .map(({ value, label: text }) => (
                    <option key={value} value={value}>
                      {text}
                    </option>
                  ))}
              </optgroup>
              <optgroup label="Explorar">
                {evaluationOptions
                  .filter(({ group }) => group === 'explore')
                  .map(({ value, label: text }) => (
                    <option key={value} value={value}>
                      {text}
                    </option>
                  ))}
              </optgroup>
            </select>
            <select
              aria-label="Experiência exigida"
              title={experienceHelp(experience, preferences.years)}
              value={experience}
              onChange={(e) => {
                const value = e.target.value as ExperienceFilter;
                setExperience(value);
                if (filter === 'best' && ['above', 'four_plus', 'unknown'].includes(value)) choose('all');
                limit(12);
              }}
            >
              <option value="any">{experienceLabels.any}</option>
              <option value="within">
                {experienceLabels.within} ({preferences.years} {preferences.years === 1 ? 'ano' : 'anos'})
              </option>
              <option value="above">{experienceLabels.above}</option>
              <option value="four_plus">{experienceLabels.four_plus}</option>
              <option value="unknown">{experienceLabels.unknown}</option>
            </select>
          </div>
          <div className="filterHelp">
            <p>
              <b>{evaluationLabels[filter]}:</b> {evaluationHelp[filter]}
            </p>
            <p>
              <b>{experienceLabels[experience]}:</b> {experienceHelp(experience, preferences.years)}
            </p>
          </div>
          {role === 'preferred' && (
            <p>
              Filtrado pelas preferências.{' '}
              <button
                className="plain"
                onClick={() => {
                  setRole('all');
                  limit(12);
                }}
              >
                Ver todas as funções
              </button>
            </p>
          )}
          <div role="status">
            {notice}
            {!panel && error && <p className="bad">{error}</p>}
          </div>
          {!box ? (
            <p>A carregar vagas…</p>
          ) : !rows.length ? (
            <div className="empty">
              <h2>{!all.length ? 'Começa a tua pesquisa' : 'Sem vagas nesta seleção'}</h2>
              <p>
                {!all.length
                  ? 'Pesquisa por função nas fontes públicas ou adiciona vagas a partir dos teus alertas.'
                  : 'Experimenta outro filtro de avaliação (por exemplo «Todas as vagas», «Progressão» ou «Excluídas»), outro filtro de experiência ou outra lista.'}
              </p>
            </div>
          ) : (
            <>
              <p>
                {rows.length} {rows.length === 1 ? 'vaga' : 'vagas'} · {names[tab]}
              </p>
              {rows.slice(0, count).map((o) => {
                const d = o.details,
                  m = o.match,
                  exp = experienceSummary(d),
                  analysis = o.analysis,
                  guidance = matchGuidance(m);
                return (
                  <section className="card" key={link(o)}>
                    <div className="top">
                      <small>
                        {o.source} #{o.id} · {o.published ? 'Publicada' : 'Adicionada'} a{' '}
                        {date(o.published ?? o.added)}
                      </small>
                      <span className={'tag ' + m.status}>{statuses[m.status]}</span>
                    </div>
                    <h2>{d.role ? label(d.role) : 'Vaga #' + o.id}</h2>
                    {o.verifiedAt && (
                      <p>Última confirmação: {date(o.verifiedAt)}{o.closedAt ? ` · Marcada encerrada a ${date(o.closedAt)}` : ''}</p>
                    )}
                    <p>
                      {[
                        d.seniority !== 'UNKNOWN' ? label(d.seniority) : '',
                        d.district ? label(d.district) : '',
                        d.model !== 'unknown' ? label(d.model) : '',
                        d.workload !== 'unknown' ? label(d.workload) : '',
                        ...d.skills.slice(0, 5),
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'Condições por confirmar'}
                    </p>
                    {exp.length > 0 ? (
                      <p className="experience">
                        <b>Experiência:</b> {exp.join(' · ')}
                      </p>
                    ) : (
                      <p className="experience">
                        <b>Experiência exigida:</b> por confirmar
                      </p>
                    )}
                    {m.score !== null && (
                      <p>
                        <b>{m.score}/100</b> de adequação observada · {m.coverage}% de critérios conhecidos · não é
                        probabilidade de contratação
                      </p>
                    )}
                    {m.technicalRelevance !== null && (
                      <p>
                        Relevância técnica {m.technicalRelevance}/100 · {m.technicalCoverage}% dos sinais técnicos disponíveis ·{' '}
                        {eligibilityLabels[m.eligibility]}
                      </p>
                    )}
                    {guidance.mismatchNote && <p className="warn">{guidance.mismatchNote}</p>}
                    {o.feedback && (
                      <p className={o.feedback.score > 0 ? 'feedbackPositive' : 'feedbackNegative'}>
                        <b>Feedback:</b> {o.feedback.reason}
                      </p>
                    )}
                    {analysis ? (
                      <p>
                        <b>Descrição:</b> {analysisStatusLabels[analysis.status]}
                        {analysis.coverage !== null ? ` · ${analysis.coverage}% de cobertura` : ''}
                        {analysis.lastSuccessAt ? ` · atualizada a ${date(analysis.lastSuccessAt)}` : ''}
                        {analysis.failureReason
                          ? ` · ${failureLabels[analysis.failureReason] ?? 'erro na análise'}`
                          : ''}
                        {analysis.manualInformationSupplied ? ' · inclui dados confirmados manualmente' : ''}
                      </p>
                    ) : (
                      <p>
                        <b>Descrição:</b> Não analisada
                      </p>
                    )}
                    {analysis?.stale && (
                      <p className="warn">
                        <b>Análise desatualizada:</b> gerada com uma versão anterior da extração; reanalisa a vaga para
                        atualizar os dados.
                      </p>
                    )}
                    {m.exclusions.length > 0 && (
                      <p className="bad" role="note">
                        <b>Excluída:</b> {m.exclusions.join(' · ')}
                      </p>
                    )}
                    {guidance.blockedConfirmation && m.questions.length > 0 && (
                      <p className="pending">
                        <b>Para confirmar:</b> {m.questions.join(' · ')}
                      </p>
                    )}
                    <details>
                      <summary>Ver evidência, lacunas e critérios</summary>
                      <p>
                        Referência {o.id} · {m.coverage}% dos critérios avaliados
                      </p>
                      {m.reasons.length > 0 && (
                        <>
                          <h4>Evidência e critérios avaliados</h4>
                          <ul>
                            {m.reasons.map((r) => (
                              <li key={r}>{r}</li>
                            ))}
                          </ul>
                        </>
                      )}
                      {m.questions.length > 0 && (
                        <>
                          <h4>{guidance.confirmHeading}</h4>
                          {guidance.confirmNote && <p>{guidance.confirmNote}</p>}
                          <ul>
                            {m.questions.map((q) => (
                              <li key={q}>{q}</li>
                            ))}
                          </ul>
                        </>
                      )}
                    </details>
                    <Application item={o} onReload={refreshBox} />
                    <Cv
                      item={o}
                      onVersion={(v) =>
                        setBox(
                          (current) =>
                            current && {
                              ...current,
                              items: current.items.map((item) =>
                                item.source === o.source && item.id === o.id
                                  ? {
                                      ...item,
                                      versions: [v, ...(item.versions ?? []).filter((old) => old.id !== v.id)],
                                    }
                                  : item,
                              ),
                            },
                        )
                      }
                    />
                    <div className="buttons">
                      <a href={link(o)} target="_blank" rel="noreferrer">
                        Abrir candidatura <Arrow />
                      </a>
                      {canAnalyse(o.source) && (
                        <button
                          className="plain"
                          disabled={busy}
                          onClick={() => act('/analyse-item', 'POST', { ref: ref(o) })}
                        >
                          {analysis?.status === 'analysed' ? 'Reanalisar descrição' : 'Analisar descrição'}
                        </button>
                      )}
                      <button
                        className="plain"
                        onClick={async (e) => {
                          const button = e.currentTarget;
                          try {
                            await navigator.clipboard.writeText(link(o));
                            button.textContent = 'Copiado';
                            setTimeout(() => {
                              button.textContent = 'Copiar link';
                            }, 1600);
                          } catch {
                            window.prompt('Copia o link da candidatura', link(o));
                          }
                        }}
                      >
                        Copiar link
                      </button>
                      <button className="plain" onClick={() => show(o)}>
                        Editar condições
                      </button>
                      <button
                        className="plain"
                        disabled={busy}
                        onClick={() => act('/item', 'PATCH', { ref: ref(o), closed: !o.closedAt })}
                      >
                        {o.closedAt ? 'Reabrir vaga' : 'Marcar encerrada'}
                      </button>
                      <select
                        aria-label="Estado da vaga"
                        value={o.state}
                        disabled={busy}
                        onChange={(e) => change(o, e.target.value as State)}
                      >
                        <option value="new">Nova</option>
                        <option value="saved">Guardada</option>
                        <option value="applied">Candidatei-me</option>
                        <option value="ignored">Ignorada</option>
                      </select>
                    </div>
                  </section>
                );
              })}
              {rows.length > count && <button onClick={() => limit(count + 12)}>Mostrar mais</button>}
            </>
          )}
        </article>
      </div>
      <Health />
      {panel && box && (
        <Dialog
          close={() => {
            show(null);
            warn('');
          }}
        >
          <fieldset disabled={busy}>
            {panel === 'resume' ? (
              <Resume
                done={() => {
                  show(null);
                  tell('Perfil guardado. Já podes gerar o CV em cada vaga.');
                }}
              />
            ) : panel === 'profile' ? (
              <Profile
                initial={box.preferences}
                save={(p) => act('/preferences', 'PUT', p)}
                restore={(id) => act('/preferences/restore', 'POST', { id })}
              />
            ) : panel === 'links' ? (
              <ImportLinks save={(refs) => act('/links', 'POST', refs)} />
            ) : (
              <Edit
                initial={panel.details}
                reference={ref(panel)}
                save={(details) => act('/item', 'PATCH', { ref: ref(panel), details })}
              />
            )}
          </fieldset>
          {error && <p role="alert">{error}</p>}
        </Dialog>
      )}
    </main>
  );
}
function Health() {
  const [view, setView] = useState<HealthView | null>(null);

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      const latest = await fetchHealth();
      if (active) setView(latest);
    };
    void refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  return (
    <footer>
      {view === null ? (
        <p>A verificar o estado…</p>
      ) : (
        <dl>
          {describeHealth(view).map(({ label, text, tone }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd className={tone}>{text}</dd>
            </div>
          ))}
        </dl>
      )}
    </footer>
  );
}
