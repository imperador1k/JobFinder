import { useEffect, useState } from 'react';
import {
  canAnalyse,
  canAnalyseWithAi,
  hintsSchema,
  type Hints,
  CONTRACTS,
  LOCATIONS,
  ROLES,
  TECHNOLOGIES,
  SENIORITIES,
  WORK_MODELS,
  workloads,
  hours,
  periods,
  answers,
  link,
  preferencesSchema,
  type PreferenceHistoryEntry,
  type Preferences,
  type Details,
  type Reference,
} from '@jobfinder/shared';
import { alertLinks, references } from './links.ts';

const labels: Record<string, string> = {
  NIGHT_WORK: 'Trabalho noturno',
  ON_CALL: 'Prevenção',
  SHIFT_WORK: 'Turnos',
  WEEKEND_WORK: 'Fim de semana',
  DRIVING_LICENCE: 'Carta de condução',
  OWN_VEHICLE: 'Veículo próprio',
  RELOCATION: 'Mudança de residência',
  TRAVEL: 'Viagens',
  WORK_PERMIT: 'Autorização de trabalho',
  remote: 'Remoto',
  hybrid: 'Híbrido',
  on_site: 'Presencial',
  unknown: 'Por confirmar',
  UNKNOWN: 'Por confirmar',
  yes: 'Sim',
  no: 'Não',
  part_time: 'Part-time',
  full_time: 'Full-time',
  fixed: 'Fixo',
  rotating: 'Turnos rotativos obrigatórios',
  night: 'Noites obrigatórias',
  regular_on_call: 'Prevenção regular obrigatória',
  exams_only: 'Só exames · jan–fev',
  classes: 'Aulas',
  both: 'Exames e aulas',
  fixed_term: 'A termo',
  permanent: 'Sem termo',
  professional_internship: 'Estágio profissional',
  academic_internship: 'Estágio académico',
  services: 'Prestação de serviços',
  LISBOA: 'Lisboa',
  SANTAREM: 'Santarém',
  COIMBRA: 'Coimbra',
  SETUBAL: 'Setúbal',
  EVORA: 'Évora',
  ACORES: 'Açores',
  APPLICATION_SUPPORT: 'Suporte aplicacional',
  TECHNICAL_SUPPORT: 'Suporte técnico',
  LINUX_ADMINISTRATION: 'Administração Linux',
  SYSTEMS_ADMINISTRATION: 'Administração de sistemas',
  IT_OPERATIONS: 'Operações de TI',
  SOFTWARE_DEVELOPMENT: 'Desenvolvimento de software',
  INFRASTRUCTURE: 'Infraestrutura',
  BACKEND_DEVELOPMENT: 'Backend',
  NETWORK_ENGINEERING: 'Engenharia de redes',
  DEVOPS: 'DevOps',
  CLOUD_ENGINEERING: 'Cloud',
  ENTRY_LEVEL: 'Início de carreira',
  INTERNSHIP: 'Estágio',
  JUNIOR: 'Júnior',
  GRADUATE: 'Recém-formado',
  ASSOCIATE: 'Associate',
  ENGINEER_I: 'Engineer I',
  LEVEL_1: 'Nível 1',
  ENGINEER_II: 'Engineer II',
  LEVEL_2: 'Nível 2',
  ENGINEER_III: 'Engineer III',
  LEVEL_3: 'Nível 3',
  MID: 'Intermédio',
  SENIOR: 'Sénior',
  STAFF: 'Staff',
  PRINCIPAL: 'Principal',
  MANAGER: 'Gestão',
  DIRECTOR: 'Direção',
  GENERAL: 'Experiência geral',
  IT_SUPPORT: 'Suporte de TI',
  CLOUD: 'Cloud',
  NETWORKING: 'Redes',
  SECURITY: 'Segurança',
  OTHER: 'Outra área',
  REQUIRED: 'Obrigatória',
  PREFERRED: 'Preferida',
  OPTIONAL: 'Opcional',
  MENTIONED: 'Mencionada',
};
export const label = (s: string) => labels[s] ?? s[0] + s.slice(1).toLowerCase().replaceAll('_', ' ');

export function formatYears(min: number, max: number | null): string {
  if (max === null) return `${min}+ ${min === 1 ? 'ano' : 'anos'}`;
  if (max === min) return `${min} ${min === 1 ? 'ano' : 'anos'}`;
  return `${min}–${max} anos`;
}

/** Human-readable extracted experience; preferred/optional/unknown never become mandatory. */
export function experienceSummary(details: Pick<Details, 'experienceRequirements' | 'yearsRequired'>): string[] {
  if (details.experienceRequirements.length > 0)
    return details.experienceRequirements.map(
      ({ area, min, max, requirement }) => `${label(requirement)} · ${label(area)}: ${formatYears(min, max)}`,
    );
  if (details.yearsRequired !== null) return [`Obrigatória · ${formatYears(details.yearsRequired, null)}`];
  return [];
}

function Multiple<T extends string>({
  name,
  options,
  value,
  change,
}: {
  name: string;
  options: readonly T[];
  value: T[];
  change: (v: T[]) => void;
}) {
  return (
    <details className="multi">
      <summary>
        {name} · {value.length}
      </summary>
      <div>
        {options.map((v) => (
          <label key={v}>
            <input
              type="checkbox"
              checked={value.includes(v)}
              onChange={(e) => change(e.target.checked ? [...value, v] : value.filter((x) => x !== v))}
            />
            {label(v)}
          </label>
        ))}
      </div>
    </details>
  );
}

const preferenceSummary = (p: Preferences) =>
  [
    `Áreas: ${p.roles.map(label).join(', ')}`,
    `Competências: ${p.skills.map(label).join(', ') || 'nenhuma'}`,
    `Distritos: ${p.districts.map(label).join(', ') || 'nenhum'}`,
    `Regimes: ${p.models.map(label).join(', ')}`,
    `Anos: ${p.years} · Viagem: ${p.commute} min · Aulas: ${p.classStart}-${p.practicalStart}`,
    `Pesquisa diária: ${p.daily ? `sim (${p.dailyTime ?? '07:00'}, Lisboa)` : 'não'}`,
  ].join(' · ');

const samePreferences = (a: Preferences, b: Preferences) =>
  JSON.stringify(preferencesSchema.parse(a)) === JSON.stringify(preferencesSchema.parse(b));

const preferenceDate = (t: number) =>
  new Date(t).toLocaleString('pt-PT', {
    timeZone: 'Europe/Lisbon',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

export function Profile({
  initial,
  save,
  restore,
}: {
  initial: Preferences;
  save: (v: Preferences) => void;
  restore: (id: number) => void;
}) {
  const [p, set] = useState(initial);
  const [history, setHistory] = useState<PreferenceHistoryEntry[]>();
  const [historyError, setHistoryError] = useState('');
  useEffect(() => {
    let active = true;
    fetch('/api/v1/discovery/preferences/history', { signal: AbortSignal.timeout(10000) })
      .then(async (res) => {
        if (!res.ok) throw Error();
        return (await res.json()) as { items?: PreferenceHistoryEntry[] };
      })
      .then((data) => {
        if (active) setHistory(Array.isArray(data.items) ? data.items : []);
      })
      .catch(() => {
        if (active) {
          setHistory([]);
          setHistoryError('Não foi possível carregar o histórico de preferências.');
        }
      });
    return () => {
      active = false;
    };
  }, []);
  return (
    <>
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save(p);
      }}
    >
      <h2>Preferências de procura</h2>
      <p>
        As competências incluem projetos e homelab. Conta apenas experiência profissional relevante no campo dos
        anos.
      </p>
      <p>A disponibilidade por intervalos de datas edita-se em «O meu CV», na secção «Disponibilidade por datas».</p>
      <div className="fields">
        <label>
          Anos profissionais em TI
          <input
            type="number"
            min="0"
            max="30"
            required
            value={p.years}
            onChange={(e) => set({ ...p, years: +e.target.value })}
          />
        </label>
        <label>
          Viagem até às aulas (min)
          <input
            type="number"
            min="0"
            max="240"
            required
            value={p.commute}
            onChange={(e) => set({ ...p, commute: +e.target.value })}
          />
        </label>
        <label>
          Início das teóricas
          <input
            type="time"
            required
            value={p.classStart}
            onChange={(e) => set({ ...p, classStart: e.target.value })}
          />
        </label>
        <label>
          Início das práticas
          <input
            type="time"
            required
            min={p.classStart}
            value={p.practicalStart}
            onChange={(e) => set({ ...p, practicalStart: e.target.value })}
          />
        </label>
      </div>
      <p>
        0 min deixa a viagem por confirmar. Aulas até às 21h. Em janeiro e fevereiro, verifica os dias de exame.
      </p>
      <Multiple
        name="Áreas de interesse"
        options={ROLES}
        value={p.roles}
        change={(roles) => set({ ...p, roles })}
      />
      <Multiple
        name="Competências"
        options={TECHNOLOGIES}
        value={p.skills}
        change={(skills) => set({ ...p, skills })}
      />
      <Multiple
        name="Distritos"
        options={LOCATIONS}
        value={p.districts}
        change={(districts) => set({ ...p, districts })}
      />
      <Multiple
        name="Regimes"
        options={['remote', 'hybrid', 'on_site'] as const}
        value={p.models}
        change={(models) => set({ ...p, models })}
      />
      <label className="check">
        <input type="checkbox" checked={p.daily} onChange={(e) => set({ ...p, daily: e.target.checked })} />
        Pesquisar diariamente em Lisboa com o worker ativo
      </label>
      {p.daily && (
        <>
          <label>
            Hora da pesquisa
            <input
              type="time"
              value={p.dailyTime ?? '07:00'}
              onChange={(e) => set({ ...p, dailyTime: e.target.value })}
            />
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={p.manualSearchSatisfiesDaily}
              onChange={(e) => set({ ...p, manualSearchSatisfiesDaily: e.target.checked })}
            />
            Uma pesquisa manual depois desta hora conta como a pesquisa diária
          </label>
        </>
      )}
      {preferencesSchema.safeParse(p).success ? (
        <button>Guardar preferências</button>
      ) : (
        <p>Escolhe uma área e um regime e verifica os horários.</p>
      )}
    </form>
    <section className="preferenceHistory">
      <h3>Histórico de preferências</h3>
      <p>
        Guardado apenas quando guardas uma alteração explícita. Restaurar aplica essa versão com as regras atuais de
        compatibilidade: nunca ignora exclusões, lacunas por confirmar ou factos desconhecidos.
      </p>
      {historyError && <p role="alert">{historyError}</p>}
      {history === undefined ? (
        <p>A carregar histórico.</p>
      ) : history.length === 0 ? (
        <p>Ainda sem versões guardadas.</p>
      ) : (
        <ol>
          {history.map((entry) => {
            const current = samePreferences(entry.preferences, initial);
            return (
              <li key={entry.id}>
                <p>
                  <strong>{preferenceDate(entry.savedAt)}</strong>
                  {current ? ' · versão atual' : ''}
                </p>
                <p className="preferenceSummary">{preferenceSummary(entry.preferences)}</p>
                {!current && (
                  <button type="button" className="plain" onClick={() => restore(entry.id)}>
                    Restaurar esta versão
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
    </>
  );
}

export function Edit({
  initial,
  reference,
  save,
}: {
  initial: Details;
  reference: Reference;
  save: (v: Details) => void;
}) {
  const [d, set] = useState(initial);
  const [hints, suggest] = useState<Hints>();
  const [pending, wait] = useState(false);
  const [issue, warn] = useState('');
  const [aiAssessment, assess] = useState<{
    verdict: string;
    confidence: string;
    seniority: string;
    strengths: string[];
    gaps: string[];
    questions: string[];
    explanation: string;
  }>();
  const [aiPending, waitAi] = useState(false);
  async function analyse() {
    wait(true);
    warn('');
    try {
      const response = await fetch('/api/v1/discovery/analyse', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(reference),
        signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) throw Error();
      suggest(hintsSchema.parse(await response.json()));
    } catch {
      warn('Descrição indisponível. Consulta o anúncio original.');
    } finally {
      wait(false);
    }
  }
  async function analyseAi() {
    waitAi(true);
    warn('');
    try {
      const response = await fetch('/api/v1/discovery/analyse-ai', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(reference),
        signal: AbortSignal.timeout(15000),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        warn(
          typeof data?.error?.message === 'string'
            ? data.error.message
            : 'A IA não respondeu. Usa a avaliação local.',
        );
        return;
      }
      assess(data);
    } catch {
      warn('A IA não está disponível. Usa a avaliação local.');
    } finally {
      waitAi(false);
    }
  }
  function field(key: keyof Details, title: string, options: readonly string[], nullable = false) {
    return (
      <label>
        {title}
        <select value={String(d[key] ?? '')} onChange={(e) => set({ ...d, [key]: e.target.value || null })}>
          {nullable && <option value="">Por confirmar</option>}
          {options.map((o) => (
            <option key={o} value={o}>
              {label(o)}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save(d);
      }}
    >
      <h2>Condições da vaga</h2>
      {experienceSummary(d).length > 0 && (
        <section className="hints">
          <b>Experiência extraída do anúncio</b>
          {experienceSummary(d).map((text) => (
            <p key={text}>{text}</p>
          ))}
          <p>Requisitos preferidos, opcionais ou por confirmar não contam como obrigatórios.</p>
        </section>
      )}
      {canAnalyse(reference.source) && !hints && (
        <button type="button" className="plain" disabled={pending} onClick={analyse}>
          {pending ? 'A ler o anúncio…' : 'Analisar descrição'}
        </button>
      )}
      {canAnalyseWithAi(reference.source) && (
        <button
          type="button"
          className="plain"
          disabled={aiPending}
          title="Opcional: envia apenas o texto público da vaga e evidências aprovadas do perfil para a Groq."
          onClick={analyseAi}
        >
          {aiPending ? 'A avaliar com IA…' : 'Avaliar com IA'}
        </button>
      )}
      {canAnalyseWithAi(reference.source) && (
        <p>
          A avaliação com IA é opcional e só é enviada para a Groq se clicares em «Avaliar com IA». A análise local
          nunca sai do servidor.
        </p>
      )}
      {issue && <p role="alert">{issue}</p>}
      {aiAssessment && (
        <section className="hints">
          <b>
            Avaliação assistida por IA ·{' '}
            {aiAssessment.verdict === 'excellent'
              ? 'excelente'
              : aiAssessment.verdict === 'good'
                ? 'boa'
                : aiAssessment.verdict === 'stretch'
                  ? 'vale tentar com cautela'
                  : aiAssessment.verdict === 'incompatible'
                    ? 'incompatível'
                    : 'por confirmar'}
          </b>
          <p>{aiAssessment.explanation}</p>
          <p>
            Senioridade percebida: {aiAssessment.seniority} · Confiança: {aiAssessment.confidence}
          </p>
          {aiAssessment.strengths.length > 0 && <p>Pontos fortes · {aiAssessment.strengths.join(' · ')}</p>}
          {aiAssessment.gaps.length > 0 && <p>Lacunas · {aiAssessment.gaps.join(' · ')}</p>}
          {aiAssessment.questions.length > 0 && <p>Perguntas · {aiAssessment.questions.join(' · ')}</p>}
          <p>Esta análise é informativa. Confirma os dados no anúncio e guarda a avaliação determinística.</p>
        </section>
      )}
      {hints && (
        <section className="hints">
          <b>Sugestões do anúncio</b>
          <p>Seleciona apenas as competências que confirmaste. Uma menção pode ser opcional.</p>
          {hints.skills.map(({ code, requirement }) => (
            <label className="check" key={code}>
              <input
                type="checkbox"
                checked={d.skills.includes(code)}
                onChange={(e) =>
                  set({
                    ...d,
                    skills: e.target.checked ? [...d.skills, code] : d.skills.filter((s) => s !== code),
                  })
                }
              />
              {code} ·{' '}
              {requirement === 'REQUIRED'
                ? 'possível requisito'
                : requirement === 'PREFERRED'
                  ? 'valorizada'
                  : 'mencionada'}
            </label>
          ))}
          {hints.experienceRequirements.length > 0 && (
            <div>
              {hints.experienceRequirements.map((requirement) => (
                <p key={`${requirement.area}:${requirement.min}:${requirement.max}:${requirement.requirement}`}>
                  Experiência {label(requirement.requirement)} · {label(requirement.area)} ·{' '}
                  {formatYears(requirement.min, requirement.max)}
                </p>
              ))}
            </div>
          )}
          {hints.experienceRequirements.length === 0 && hints.experience && (
            <p>
              Experiência mencionada · {formatYears(hints.experience.min, hints.experience.max)} (classificação por
              confirmar)
            </p>
          )}
          {!!hints.models.length && (
            <p>Regime mencionado · {hints.models.map((m) => label(m.toLowerCase())).join(', ')}</p>
          )}
          {!!hints.conditions.length && <p>A verificar · {hints.conditions.map(label).join(', ')}</p>}
          {!hints.experience && !hints.models.length && !hints.skills.length && !hints.conditions.length && (
            <p>Não foram encontrados requisitos reconhecíveis.</p>
          )}
        </section>
      )}
      <p>
        Confirma no anúncio os dados sugeridos. Mantém em aberto tudo o que não estiver explícito. Alterar «Anos
        profissionais exigidos» substitui a lista de requisitos de experiência por um requisito obrigatório geral.
      </p>
      <div className="fields">
        {field('role', 'Função', ROLES, true)}
        {field('seniority', 'Nível', SENIORITIES)}
        {field('model', 'Regime', WORK_MODELS)}
        {field('district', 'Distrito', LOCATIONS, true)}
        {field('portugal', 'Aceita trabalho em Portugal?', answers)}
        {field('finalYear', 'Aceita finalistas?', answers)}
        <label>
          Anos profissionais exigidos (obrigatórios)
          <input
            type="number"
            min="0"
            max="30"
            placeholder="Por confirmar"
            value={d.yearsRequired ?? ''}
            onChange={(e) => {
              const yearsRequired = e.target.value === '' ? null : +e.target.value;
              set({
                ...d,
                yearsRequired,
                experienceRequirements:
                  yearsRequired === null
                    ? []
                    : [{ area: 'GENERAL', min: yearsRequired, max: null, requirement: 'REQUIRED' }],
              });
            }}
          />
        </label>
        {field('contract', 'Contrato', CONTRACTS, true)}
        {field('paid', 'Remunerado?', answers)}
        {field('minimumConfirmed', 'Cumpre o mínimo aplicável?', answers)}
        {field('workload', 'Carga horária', workloads)}
        {field('hours', 'Horário', hours)}
        <label>
          Saída (hora de Lisboa)
          <input type="time" value={d.end ?? ''} onChange={(e) => set({ ...d, end: e.target.value || null })} />
        </label>
        {field('period', 'Período abrangido', periods)}
      </div>
      <Multiple
        name="Competências pedidas"
        options={TECHNOLOGIES}
        value={d.skills}
        change={(skills) => set({ ...d, skills })}
      />
      <button>Guardar e avaliar</button>
    </form>
  );
}

export function ImportLinks({ save }: { save: (v: Reference[]) => void }) {
  const [text, set] = useState('');
  const [error, warn] = useState('');
  const refs = references(text);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save(refs);
      }}
    >
      <h2>Adicionar vagas</h2>
      <p>
        Cola ligações diretas do LinkedIn, Net-Empregos, Indeed, Jobicy, Himalayas ou das empresas suportadas da Greenhouse e
        SmartRecruiters. Também podes abrir um alerta de emprego em formato .eml.
      </p>
      <label>
        Ligações
        <textarea
          rows={5}
          value={text}
          onChange={(e) => set(e.target.value)}
          placeholder="https://www.linkedin.com/jobs/view/…"
        />
      </label>
      <label>
        Alerta de email · até 2 MB
        <input
          type="file"
          accept=".eml,message/rfc822"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            try {
              if (file.size > 2_000_000) throw Error();
              const matches = await alertLinks(await file.arrayBuffer());
              warn(matches.length ? '' : 'Nenhuma ligação direta reconhecida no alerta.');
              set((t) => [t, ...matches.map(link)].join('\n'));
            } catch {
              warn('Não foi possível ler o alerta. Verifica o formato e o tamanho.');
            }
          }}
        />
      </label>
      <p>
        O email fica no navegador. Guardamos a referência e o link limpo de cada anúncio reconhecido. Links de
        redirecionamento podem não ser reconhecidos.
      </p>
      {text.trim() && (
        <details>
          <summary>Links reconhecidos ({refs.length})</summary>
          {refs.map((r) => (
            <p key={link(r)}>
              <a href={link(r)} target="_blank" rel="noreferrer">
                {r.source} #{r.id}
              </a>
            </p>
          ))}
        </details>
      )}
      {text.trim() && !refs.length && (
        <p role="alert">Nenhum link suportado. Abre o anúncio e copia o endereço direto.</p>
      )}
      {error && <p role="alert">{error}</p>}
      <button disabled={!refs.length || refs.length > 100}>Adicionar vagas ({refs.length}/100)</button>
    </form>
  );
}
