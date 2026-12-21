import { useEffect, useState } from 'react';
import {
  AVAILABILITY_KINDS,
  AVAILABILITY_KIND_LABELS,
  PROFILE_VERSION,
  ROLES,
  TECHNOLOGIES,
  availabilityForDate,
  candidateProfileSchema,
  createId,
  normalizeHandle,
  parseProfile,
  type AvailabilityKind,
  type CandidateProfile,
  type CvMode,
} from '@jobfinder/shared';

const tagsText = (tags: readonly string[]) => tags.join(', ');
const parseTags = (text: string) =>
  [
    ...new Set(
      text
        .split(/[,\s]+/)
        .map((tag) => tag.trim().toUpperCase())
        .filter(Boolean),
    ),
  ];

const starter: CandidateProfile = {
  version: PROFILE_VERSION,
  personal: { fullName: '', email: '', location: 'Portugal' },
  headlines: [
    {
      id: 'headline-starter-1',
      title: 'Computer Engineering Student | Backend Development',
      tags: ['SOFTWARE_DEVELOPMENT', 'BACKEND_DEVELOPMENT', 'NODEJS', 'TYPESCRIPT'],
    },
    {
      id: 'headline-starter-2',
      title: 'Computer Engineering Student | Linux & IT Operations',
      tags: ['IT_OPERATIONS', 'SYSTEMS_ADMINISTRATION', 'LINUX', 'DEVOPS'],
    },
  ],
  summaries: [
    {
      id: 'summary-starter-1',
      text: 'Final-year Computer Engineering student building TypeScript applications and running a personal Linux homelab. I investigate service, network and permission problems using logs and command-line tools.',
      tags: ['SOFTWARE_DEVELOPMENT', 'BACKEND_DEVELOPMENT', 'TYPESCRIPT', 'LINUX'],
      aiTextConsent: false,
    },
  ],
  skills: [
    {
      id: 'skill-starter-1',
      name: 'TypeScript',
      category: 'Programming',
      projectIds: [],
      professionalUse: false,
      includeInCv: true,
      tags: ['TYPESCRIPT', 'NODEJS'],
    },
    {
      id: 'skill-starter-2',
      name: 'Linux',
      category: 'Systems',
      projectIds: [],
      professionalUse: false,
      includeInCv: true,
      tags: ['LINUX', 'IT_OPERATIONS'],
    },
  ],
  projects: [
    {
      id: 'project-starter-1',
      name: 'JobFinder',
      category: 'personal_project',
      technologies: ['TypeScript', 'Fastify', 'SQLite', 'React'],
      bullets: [
        {
          id: 'project-starter-1-bullet-1',
          text: 'Built a local job search tool with tests for interrupted imports.',
        },
      ],
      features: [],
      problemsSolved: [],
      decisions: [],
      results: [],
      visibility: 'public',
      includeInCv: true,
      aiTextConsent: false,
      tags: ['TYPESCRIPT', 'NODEJS', 'BACKEND_DEVELOPMENT'],
    },
    {
      id: 'project-starter-2',
      name: 'Personal homelab',
      category: 'homelab',
      technologies: ['Linux', 'Nextcloud', 'Pi-hole', 'Tailscale'],
      bullets: [
        {
          id: 'project-starter-2-bullet-1',
          text: 'Maintain self-hosted services and investigate DNS, configuration and permissions issues using logs.',
        },
      ],
      features: [],
      problemsSolved: [],
      decisions: [],
      results: [],
      visibility: 'public',
      includeInCv: true,
      aiTextConsent: false,
      tags: ['LINUX', 'IT_OPERATIONS', 'DNS'],
    },
  ],
  experience: [],
  education: [
    {
      id: 'education-starter-1',
      degree: 'BSc in Computer Engineering',
      institution: 'Instituto Politécnico de Tomar',
      end: '2027-07',
      status: 'expected',
      modules: [],
    },
  ],
  languages: [
    { id: 'language-starter-1', language: 'Portuguese', level: 'Native', selfAssessment: false },
    { id: 'language-starter-2', language: 'English', level: 'B1–B2', selfAssessment: true },
  ],
};

const modeInfo: Record<CvMode, string> = {
  local: 'Local: seleção determinística sem enviar dados para a Groq.',
  groq_selection: 'Groq (seleção): envia apenas códigos da função, competências e etiquetas dos projetos.',
  groq_assisted:
    'Groq (redação assistida): envia factos aprovados do perfil para melhorar a redação; fica rascunho até aprovares. Vagas ITJobs nunca são enviadas.',
};

type FieldError = { path: string; message: string };

const lisbonToday = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Lisbon',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
};

export function Resume({ done }: { done: () => void }) {
  const [p, setP] = useState<CandidateProfile>(starter);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<FieldError[]>([]);
  const [message, setMessage] = useState('');
  const [photoExists, setPhotoExists] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    Promise.all([
      fetch('/api/v1/profile', { signal: controller.signal }).then(async (res) => {
        if (!res.ok) throw new Error('profile');
        return res.json();
      }),
      fetch('/api/v1/profile/photo', { signal: controller.signal })
        .then((res) => (res.ok ? res.json() : { exists: false }))
        .catch(() => ({ exists: false })),
    ])
      .then(([data, photo]) => {
        if (!active) return;
        if (data.profile) {
          const converted = parseProfile(data.profile);
          setP(converted);
        } else {
          setP(starter);
        }
        setPhotoExists(Boolean(photo.exists));
        setLoaded(true);
      })
      .catch(() => {
        if (!active) return;
        setMessage('Não foi possível abrir o perfil guardado. Revê os campos ou guarda novamente.');
        setLoaded(true);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  function update(change: (draft: CandidateProfile) => void) {
    setP((current) => {
      const draft = structuredClone(current);
      change(draft);
      return draft;
    });
    setMessage('');
  }
  const err = (path: string) => errors.find((item) => item.path === path)?.message;

  function validate(): CandidateProfile | undefined {
    const draft = structuredClone(p);
    const personal = draft.personal;
    const handleErrors: FieldError[] = [];
    for (const kind of ['github', 'linkedin'] as const) {
      const raw = personal[kind]?.trim();
      if (!raw) {
        delete personal[kind];
        continue;
      }
      const normalized = normalizeHandle(raw, kind);
      if (!normalized) {
        handleErrors.push({ path: `personal.${kind}`, message: `Indicador de ${kind} inválido. Usa o utilizador ou o URL do perfil.` });
      } else {
        personal[kind] = normalized;
      }
    }
    setP(draft);
    const parsed = candidateProfileSchema.safeParse(draft);
    if (!parsed.success || handleErrors.length) {
      const list: FieldError[] = [
        ...handleErrors,
        ...(parsed.success
          ? []
          : parsed.error.issues.map((issue) => ({
              path: issue.path.join('.'),
              message: issue.message,
            }))),
      ];
      setErrors(list);
      setMessage(`Há ${list.length} campo(s) a corrigir antes de guardar.`);
      return undefined;
    }
    setErrors([]);
    return parsed.data;
  }

  async function uploadPhoto(file: File) {
    if (!/^image\/jpeg$/i.test(file.type)) {
      setMessage('Escolhe uma fotografia JPEG.');
      return;
    }
    if (file.size > 1_500_000) {
      setMessage('A fotografia deve ter até 1,5 MB.');
      return;
    }
    setPhotoBusy(true);
    setMessage('');
    try {
      const buffer = new Uint8Array(await file.arrayBuffer());
      let binary = '';
      for (const byte of buffer) binary += String.fromCharCode(byte);
      const res = await fetch('/api/v1/profile/photo', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: btoa(binary) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error?.message || 'Não foi possível guardar a fotografia.');
      setPhotoExists(true);
      setMessage('Fotografia guardada.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Não foi possível guardar a fotografia.');
    } finally {
      setPhotoBusy(false);
    }
  }
  async function removePhoto() {
    setPhotoBusy(true);
    try {
      const res = await fetch('/api/v1/profile/photo', { method: 'DELETE' });
      if (!res.ok) throw new Error();
      setPhotoExists(false);
      setMessage('Fotografia removida.');
    } catch {
      setMessage('Não foi possível remover a fotografia.');
    } finally {
      setPhotoBusy(false);
    }
  }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    const validated = validate();
    if (!validated) return;
    setBusy(true);
    try {
      const res = await fetch('/api/v1/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(validated),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error?.message || 'Verifica os campos do perfil.');
      }
      setMessage('Perfil guardado.');
      done();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Erro ao guardar o perfil.');
    } finally {
      setBusy(false);
    }
  }

  if (!loaded) return <p>{message || 'A abrir perfil…'}</p>;

  const field = (
    label: string,
    value: string | undefined,
    change: (value: string) => void,
    path?: string,
    options?: { textarea?: boolean; rows?: number; placeholder?: string },
  ) => (
    <label className={err(path ?? '') ? 'invalid' : undefined}>
      {label}
      {options?.textarea ? (
        <textarea
          rows={options.rows ?? 3}
          value={value ?? ''}
          placeholder={options?.placeholder}
          onChange={(e) => change(e.target.value)}
        />
      ) : (
        <input
          value={value ?? ''}
          placeholder={options?.placeholder}
          onChange={(e) => change(e.target.value)}
        />
      )}
      {path && err(path) && <small className="bad">{err(path)}</small>}
    </label>
  );
  const checkbox = (label: string, checked: boolean, change: (checked: boolean) => void) => (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => change(e.target.checked)} /> {label}
    </label>
  );
  const move = <T,>(list: T[], index: number, direction: -1 | 1) => {
    const next = index + direction;
    if (next < 0 || next >= list.length) return;
    [list[index], list[next]] = [list[next]!, list[index]!];
  };
  const lines = (value: string) => value.split('\n').map((line) => line.trim()).filter(Boolean);
  const bubbleList = (prefix: string, values: string[], change: (next: string[]) => void) =>
    field(prefix, values.join('\n'), (text) => change(lines(text)), undefined, {
      textarea: true,
      rows: Math.min(6, Math.max(2, values.length + 1)),
      placeholder: 'Um item por linha',
    });
  const tagsField = (value: string[], change: (next: string[]) => void) =>
    field(
      'Etiquetas (códigos `ROLES`/`TECHNOLOGIES`, separados por vírgula)',
      tagsText(value),
      (text) => change(parseTags(text) as typeof value),
      undefined,
      { placeholder: 'LINUX, IT_OPERATIONS, TYPESCRIPT' },
    );

  const ranges = p.personal.availabilityRanges ?? [];
  const today = lisbonToday();
  const todayRange = availabilityForDate(ranges, today);

  return (
    <form className="resume-form" onSubmit={save}>
      <h2>O meu CV</h2>
      <p>
        Perfil estruturado e privado. Os dados ficam na pasta local <code>data/cv/</code>. O modelo do PDF é fixo e
        cada vaga pode ser adaptada sem alterar este perfil.
      </p>
      {errors.length > 0 && (
        <div className="errors" role="alert">
          <b>Corrige antes de guardar:</b>
          <ul>
            {errors.slice(0, 8).map((item, index) => (
              <li key={index}>
                {item.path ? <code>{item.path}</code> : 'Perfil'}: {item.message}
              </li>
            ))}
          </ul>
          {errors.length > 8 && <p>… e mais {errors.length - 8} problema(s).</p>}
        </div>
      )}
      <section>
        <h3>Dados pessoais</h3>
        <div className="fields">
          {field('Nome completo *', p.personal.fullName, (v) => update((d) => void (d.personal.fullName = v)), 'personal.fullName')}
          {field('Nome a mostrar no CV', p.personal.displayName, (v) => update((d) => void (v ? (d.personal.displayName = v) : delete d.personal.displayName)), 'personal.displayName')}
          {field('Email *', p.personal.email, (v) => update((d) => void (d.personal.email = v)), 'personal.email')}
          {field('Telefone', p.personal.phone, (v) => update((d) => void (v ? (d.personal.phone = v) : delete d.personal.phone)), 'personal.phone')}
          {field('Localização *', p.personal.location, (v) => update((d) => void (d.personal.location = v)), 'personal.location')}
          {field('Disponibilidade (texto curto para o CV)', p.personal.availability, (v) => update((d) => void (v ? (d.personal.availability = v) : delete d.personal.availability)), 'personal.availability')}
          {field('Conclusão prevista (AAAA ou AAAA-MM)', p.personal.graduationDate, (v) => update((d) => void (v ? (d.personal.graduationDate = v) : delete d.personal.graduationDate)), 'personal.graduationDate', { placeholder: '2027-07' })}
          {field('GitHub (utilizador ou URL completa)', p.personal.github, (v) => update((d) => void (d.personal.github = v || undefined)), 'personal.github', { placeholder: 'https://github.com/utilizador' })}
          {field('LinkedIn (identificador ou URL completa)', p.personal.linkedin, (v) => update((d) => void (d.personal.linkedin = v || undefined)), 'personal.linkedin', { placeholder: 'https://www.linkedin.com/in/utilizador/' })}
          {field('Portfólio (URL HTTPS)', p.personal.portfolio, (v) => update((d) => void (v ? (d.personal.portfolio = v) : delete d.personal.portfolio)), 'personal.portfolio', { placeholder: 'https://exemplo.pt' })}
        </div>
      </section>

      <section>
        <h3>Disponibilidade por datas</h3>
        <p className="hint">
          Planeamento privado guardado apenas no perfil local. Não entra no CV nem altera automaticamente
          exclusões do matching; o texto curto acima continua a ser a linha do CV.
        </p>
        <p className="hint" role="status">
          {todayRange
            ? `Hoje (${today}): ${AVAILABILITY_KIND_LABELS[todayRange.kind]}${todayRange.note ? ` — ${todayRange.note}` : ''}.`
            : `Hoje (${today}): sem intervalo definido.`}
        </p>
        {err('personal.availabilityRanges') && (
          <small className="bad">{err('personal.availabilityRanges')}</small>
        )}
        {ranges.map((range, index) => {
          const base = `personal.availabilityRanges.${index}`;
          const startError = err(`${base}.start`);
          const endError = err(`${base}.end`);
          const noteError = err(`${base}.note`);
          return (
            <div key={range.id} className="row">
              <div className="fields">
                <label className={startError ? 'invalid' : undefined}>
                  Início
                  <input
                    type="date"
                    value={range.start}
                    onChange={(e) =>
                      update((d) => void (d.personal.availabilityRanges![index]!.start = e.target.value))
                    }
                  />
                  {startError && <small className="bad">{startError}</small>}
                </label>
                <label className={endError ? 'invalid' : undefined}>
                  Fim
                  <input
                    type="date"
                    min={range.start || undefined}
                    value={range.end}
                    onChange={(e) =>
                      update((d) => void (d.personal.availabilityRanges![index]!.end = e.target.value))
                    }
                  />
                  {endError && <small className="bad">{endError}</small>}
                </label>
                <label>
                  Estado
                  <select
                    value={range.kind}
                    onChange={(e) =>
                      update(
                        (d) =>
                          void (d.personal.availabilityRanges![index]!.kind = e.target.value as AvailabilityKind),
                      )
                    }
                  >
                    {AVAILABILITY_KINDS.map((kind) => (
                      <option key={kind} value={kind}>
                        {AVAILABILITY_KIND_LABELS[kind]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={noteError ? 'invalid' : undefined}>
                  Nota (opcional)
                  <input
                    value={range.note ?? ''}
                    maxLength={120}
                    placeholder="Ex.: aulas, part-time, férias"
                    onChange={(e) =>
                      update((d) => {
                        const item = d.personal.availabilityRanges![index]!;
                        if (e.target.value) item.note = e.target.value;
                        else delete item.note;
                      })
                    }
                  />
                  {noteError && <small className="bad">{noteError}</small>}
                </label>
              </div>
              <div className="buttons">
                <button
                  type="button"
                  className="plain"
                  onClick={() =>
                    update((d) => {
                      const list = d.personal.availabilityRanges;
                      if (!list) return;
                      list.splice(index, 1);
                      if (!list.length) delete d.personal.availabilityRanges;
                    })
                  }
                >
                  Remover intervalo
                </button>
              </div>
            </div>
          );
        })}
        {ranges.length < 24 && (
          <button
            type="button"
            className="plain"
            onClick={() =>
              update((d) => {
                (d.personal.availabilityRanges ??= []).push({
                  id: createId('availability'),
                  start: '',
                  end: '',
                  kind: 'available',
                });
              })
            }
          >
            + Adicionar intervalo
          </button>
        )}
      </section>

      <section>
        <h3>Fotografia (opcional)</h3>
        <p>{photoExists ? 'Existe uma fotografia JPEG guardada.' : 'Sem fotografia guardada; o CV será gerado sem foto.'}</p>
        <div className="buttons">
          <input
            type="file"
            accept="image/jpeg,.jpg,.jpeg"
            disabled={photoBusy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void uploadPhoto(file);
            }}
          />
          {photoExists && (
            <button type="button" className="plain" disabled={photoBusy} onClick={() => void removePhoto()}>
              Remover fotografia
            </button>
          )}
        </div>
        <small>A fotografia é recortada para o modelo do CV e nunca sai do servidor local.</small>
      </section>

      <section>
        <h3>Perfil profissional e títulos</h3>
        {p.headlines.map((headline, index) => (
          <details key={headline.id} open>
            <summary>{headline.title || 'Novo título'}</summary>
            {field('Título profissional *', headline.title, (v) => update((d) => void (d.headlines[index]!.title = v)), `headlines.${index}.title`)}
            {tagsField(headline.tags, (v) => update((d) => void (d.headlines[index]!.tags = v as typeof d.headlines[number]['tags'])))}
            {field('Vaga alvo (opcional, ex. LinkedIn:123)', headline.target, (v) => update((d) => void (v ? (d.headlines[index]!.target = v) : delete d.headlines[index]!.target)))}
            <div className="buttons">
              <button type="button" className="plain" onClick={() => update((d) => move(d.headlines, index, -1))}>↑</button>
              <button type="button" className="plain" onClick={() => update((d) => move(d.headlines, index, 1))}>↓</button>
              <button type="button" className="plain" onClick={() => update((d) => void d.headlines.splice(index, 1))}>Remover</button>
            </div>
          </details>
        ))}
        <button type="button" className="plain" onClick={() => update((d) => d.headlines.push({ id: createId('headline'), title: '', tags: [] }))}>+ Adicionar título</button>
      </section>

      <section>
        <h3>Resumos</h3>
        {p.summaries.map((summary, index) => (
          <details key={summary.id} open>
            <summary>{summary.text.slice(0, 60) || 'Novo resumo'}</summary>
            {field('Texto do resumo *', summary.text, (v) => update((d) => void (d.summaries[index]!.text = v)), `summaries.${index}.text`, { textarea: true, rows: 4 })}
            {tagsField(summary.tags, (v) => update((d) => void (d.summaries[index]!.tags = v as typeof d.summaries[number]['tags'])))}
            {field('Vaga alvo (opcional)', summary.target, (v) => update((d) => void (v ? (d.summaries[index]!.target = v) : delete d.summaries[index]!.target)))}
            {checkbox('Autorizo redação assistida por IA deste resumo', summary.aiTextConsent, (v) => update((d) => void (d.summaries[index]!.aiTextConsent = v)))}
            <div className="buttons">
              <button type="button" className="plain" onClick={() => update((d) => move(d.summaries, index, -1))}>↑</button>
              <button type="button" className="plain" onClick={() => update((d) => move(d.summaries, index, 1))}>↓</button>
              <button type="button" className="plain" onClick={() => update((d) => void d.summaries.splice(index, 1))}>Remover</button>
            </div>
          </details>
        ))}
        <button type="button" className="plain" onClick={() => update((d) => d.summaries.push({ id: createId('summary'), text: '', tags: [], aiTextConsent: false }))}>+ Adicionar resumo</button>
      </section>

      <section>
        <h3>Competências</h3>
        {p.skills.map((skill, index) => (
          <details key={skill.id}>
            <summary>{skill.name || 'Nova competência'} {skill.category ? `· ${skill.category}` : ''}</summary>
            <div className="fields">
              {field('Nome *', skill.name, (v) => update((d) => void (d.skills[index]!.name = v)), `skills.${index}.name`)}
              {field('Categoria *', skill.category, (v) => update((d) => void (d.skills[index]!.category = v)), `skills.${index}.category`)}
              <label>
                Nível
                <select
                  value={skill.level ?? ''}
                  onChange={(e) => update((d) => void (e.target.value ? (d.skills[index]!.level = e.target.value as never) : delete d.skills[index]!.level))}
                >
                  <option value="">Não indicado</option>
                  <option value="EXPOSURE">Exposição</option>
                  <option value="WORKING">Em trabalho</option>
                  <option value="PROFICIENT">Proficiente</option>
                  <option value="ADVANCED">Avançado</option>
                </select>
              </label>
              {field('Contexto', skill.context, (v) => update((d) => void (v ? (d.skills[index]!.context = v) : delete d.skills[index]!.context)))}
              {field('Evidência (opcional)', skill.evidence, (v) => update((d) => void (v ? (d.skills[index]!.evidence = v) : delete d.skills[index]!.evidence)))}
              {field('IDs de projetos associados (vírgula)', skill.projectIds.join(', '), (v) => update((d) => { d.skills[index]!.projectIds = parseTags(v).map((x) => x.toLowerCase()); }))}
              {checkbox('Usada profissionalmente', skill.professionalUse, (v) => update((d) => void (d.skills[index]!.professionalUse = v)))}
              {checkbox('Incluir no CV', skill.includeInCv, (v) => update((d) => void (d.skills[index]!.includeInCv = v)))}
              {checkbox('Usar no matching', skill.includeInMatching ?? skill.includeInCv, (v) => update((d) => void (d.skills[index]!.includeInMatching = v)))}
            </div>
            {tagsField(skill.tags, (v) => update((d) => void (d.skills[index]!.tags = v as typeof d.skills[number]['tags'])))}
            <div className="buttons">
              <button type="button" className="plain" onClick={() => update((d) => move(d.skills, index, -1))}>↑</button>
              <button type="button" className="plain" onClick={() => update((d) => move(d.skills, index, 1))}>↓</button>
              <button type="button" className="plain" onClick={() => update((d) => void d.skills.splice(index, 1))}>Remover</button>
            </div>
          </details>
        ))}
        <button type="button" className="plain" onClick={() => update((d) => d.skills.push({ id: createId('skill'), name: '', category: '', projectIds: [], professionalUse: false, includeInCv: true, tags: [] }))}>+ Adicionar competência</button>
      </section>

      <section>
        <h3>Projetos</h3>
        {p.projects.map((project, index) => (
          <details key={project.id}>
            <summary>{project.name || 'Novo projeto'}</summary>
            <div className="fields">
              {field('Nome *', project.name, (v) => update((d) => void (d.projects[index]!.name = v)), `projects.${index}.name`)}
              <label>
                Categoria
                <select
                  value={project.category}
                  onChange={(e) => update((d) => void (d.projects[index]!.category = e.target.value as never))}
                >
                  <option value="personal_project">Projeto pessoal</option>
                  <option value="academic_project">Projeto académico</option>
                  <option value="homelab">Homelab</option>
                  <option value="freelance">Projeto freelance</option>
                  <option value="open_source">Open source</option>
                </select>
              </label>
              {field('Resumo curto', project.summary, (v) => update((d) => void (v ? (d.projects[index]!.summary = v) : delete d.projects[index]!.summary)))}
              {field('Descrição', project.description, (v) => update((d) => void (v ? (d.projects[index]!.description = v) : delete d.projects[index]!.description)), undefined, { textarea: true, rows: 3 })}
              {field('Tecnologias (uma por linha)', project.technologies.join('\n'), (v) => update((d) => void (d.projects[index]!.technologies = lines(v))), undefined, { textarea: true, rows: 3 })}
              {field('Resultados (um por linha)', project.results.join('\n'), (v) => update((d) => void (d.projects[index]!.results = lines(v))), undefined, { textarea: true, rows: 2 })}
              {field('Funcionalidades (uma por linha)', project.features.join('\n'), (v) => update((d) => void (d.projects[index]!.features = lines(v))), undefined, { textarea: true, rows: 2 })}
              {field('Problemas resolvidos (um por linha)', project.problemsSolved.join('\n'), (v) => update((d) => void (d.projects[index]!.problemsSolved = lines(v))), undefined, { textarea: true, rows: 2 })}
              {field('Decisões (uma por linha)', project.decisions.join('\n'), (v) => update((d) => void (d.projects[index]!.decisions = lines(v))), undefined, { textarea: true, rows: 2 })}
              {field('Repositório (URL HTTPS)', project.repo, (v) => update((d) => void (v ? (d.projects[index]!.repo = v) : delete d.projects[index]!.repo)))}
              {field('Estado', project.status, (v) => update((d) => void (v ? (d.projects[index]!.status = v) : delete d.projects[index]!.status)))}
              <label>
                Visibilidade
                <select value={project.visibility} onChange={(e) => update((d) => void (d.projects[index]!.visibility = e.target.value as never))}>
                  <option value="public">Público (pode ir para o CV)</option>
                  <option value="private">Privado (nunca vai para o CV)</option>
                </select>
              </label>
              {checkbox('Incluir no CV', project.includeInCv, (v) => update((d) => void (d.projects[index]!.includeInCv = v)))}
              {checkbox('Autorizo redação assistida por IA deste projeto', project.aiTextConsent, (v) => update((d) => void (d.projects[index]!.aiTextConsent = v)))}
              {field('Evidência (opcional)', project.evidence, (v) => update((d) => void (v ? (d.projects[index]!.evidence = v) : delete d.projects[index]!.evidence)))}
            </div>
            {tagsField(project.tags, (v) => update((d) => void (d.projects[index]!.tags = v as typeof d.projects[number]['tags'])))}
            <h4>Pontos do projeto</h4>
            {project.bullets.map((bullet, b) => (
              <div key={bullet.id} className="row">
                {field(`Ponto ${b + 1}`, bullet.text, (v) => update((d) => void (d.projects[index]!.bullets[b]!.text = v)), `projects.${index}.bullets.${b}.text`, { textarea: true, rows: 2 })}
                <button type="button" className="plain" onClick={() => update((d) => void d.projects[index]!.bullets.splice(b, 1))}>Remover ponto</button>
              </div>
            ))}
            {project.bullets.length < 6 && (
              <button type="button" className="plain" onClick={() => update((d) => d.projects[index]!.bullets.push({ id: createId('bullet'), text: '' }))}>+ Adicionar ponto</button>
            )}
            <div className="buttons">
              <button type="button" className="plain" onClick={() => update((d) => move(d.projects, index, -1))}>↑</button>
              <button type="button" className="plain" onClick={() => update((d) => move(d.projects, index, 1))}>↓</button>
              <button type="button" className="plain" onClick={() => update((d) => void d.projects.splice(index, 1))}>Remover projeto</button>
            </div>
          </details>
        ))}
        <button type="button" className="plain" onClick={() => update((d) => d.projects.push({ id: createId('project'), name: '', category: 'personal_project', technologies: [], bullets: [], features: [], problemsSolved: [], decisions: [], results: [], visibility: 'public', includeInCv: true, aiTextConsent: false, tags: [] }))}>+ Adicionar projeto</button>
      </section>

      <section>
        <h3>Experiência</h3>
        {p.experience.map((exp, index) => (
          <details key={exp.id}>
            <summary>{exp.title || 'Nova experiência'}</summary>
            <div className="fields">
              {field('Título *', exp.title, (v) => update((d) => void (d.experience[index]!.title = v)), `experience.${index}.title`)}
              <label>
                Categoria
                <select value={exp.category} onChange={(e) => update((d) => void (d.experience[index]!.category = e.target.value as never))}>
                  {['professional_employment', 'internship', 'freelance', 'personal_project', 'academic_project', 'homelab', 'open_source'].map((category) => (
                    <option key={category} value={category}>{category}</option>
                  ))}
                </select>
              </label>
              {field('Organização', exp.organization, (v) => update((d) => void (v ? (d.experience[index]!.organization = v) : delete d.experience[index]!.organization)))}
              {field('Início (AAAA ou AAAA-MM)', exp.start, (v) => update((d) => void (v ? (d.experience[index]!.start = v) : delete d.experience[index]!.start)))}
              {field('Fim (AAAA ou AAAA-MM)', exp.end, (v) => update((d) => void (v ? (d.experience[index]!.end = v) : delete d.experience[index]!.end)))}
              {checkbox('Atual', exp.current, (v) => update((d) => void (d.experience[index]!.current = v)))}
              {field('Descrição', exp.description, (v) => update((d) => void (v ? (d.experience[index]!.description = v) : delete d.experience[index]!.description)), undefined, { textarea: true, rows: 3 })}
              {bubbleList('Responsabilidades', exp.responsibilities, (v) => update((d) => void (d.experience[index]!.responsibilities = v)))}
              {bubbleList('Resultados', exp.outcomes, (v) => update((d) => void (d.experience[index]!.outcomes = v)))}
              {bubbleList('Competências', exp.skills, (v) => update((d) => void (d.experience[index]!.skills = v)))}
              {bubbleList('Tecnologias', exp.technologies, (v) => update((d) => void (d.experience[index]!.technologies = v)))}
              {bubbleList('Links (HTTPS, um por linha)', exp.links, (v) => update((d) => void (d.experience[index]!.links = v)))}
              <label>
                Visibilidade
                <select value={exp.visibility} onChange={(e) => update((d) => void (d.experience[index]!.visibility = e.target.value as never))}>
                  <option value="public">Público</option>
                  <option value="private">Privado</option>
                </select>
              </label>
              {checkbox('Incluir no CV', exp.includeInCv, (v) => update((d) => void (d.experience[index]!.includeInCv = v)))}
              {checkbox('Autorizo redação assistida por IA', exp.aiTextConsent, (v) => update((d) => void (d.experience[index]!.aiTextConsent = v)))}
            </div>
            {tagsField(exp.tags, (v) => update((d) => void (d.experience[index]!.tags = v as typeof d.experience[number]['tags'])))}
            <h4>Pontos da experiência</h4>
            {exp.bullets.map((bullet, b) => (
              <div key={bullet.id} className="row">
                {field(`Ponto ${b + 1}`, bullet.text, (v) => update((d) => void (d.experience[index]!.bullets[b]!.text = v)), `experience.${index}.bullets.${b}.text`, { textarea: true, rows: 2 })}
                <button type="button" className="plain" onClick={() => update((d) => void d.experience[index]!.bullets.splice(b, 1))}>Remover ponto</button>
              </div>
            ))}
            {exp.bullets.length < 6 && (
              <button type="button" className="plain" onClick={() => update((d) => d.experience[index]!.bullets.push({ id: createId('bullet'), text: '' }))}>+ Adicionar ponto</button>
            )}
            <div className="buttons">
              <button type="button" className="plain" onClick={() => update((d) => move(d.experience, index, -1))}>↑</button>
              <button type="button" className="plain" onClick={() => update((d) => move(d.experience, index, 1))}>↓</button>
              <button type="button" className="plain" onClick={() => update((d) => void d.experience.splice(index, 1))}>Remover</button>
            </div>
          </details>
        ))}
        <button type="button" className="plain" onClick={() => update((d) => d.experience.push({ id: createId('experience'), category: 'internship', title: '', current: false, responsibilities: [], outcomes: [], skills: [], technologies: [], links: [], bullets: [], visibility: 'public', includeInCv: true, aiTextConsent: false, tags: [] }))}>+ Adicionar experiência</button>
      </section>

      <section>
        <h3>Formação</h3>
        {p.education.map((education, index) => (
          <details key={education.id} open>
            <summary>{education.degree || 'Nova formação'}</summary>
            <div className="fields">
              {field('Curso/grau *', education.degree, (v) => update((d) => void (d.education[index]!.degree = v)), `education.${index}.degree`)}
              {field('Instituição', education.institution, (v) => update((d) => void (v ? (d.education[index]!.institution = v) : delete d.education[index]!.institution)))}
              {field('Início', education.start, (v) => update((d) => void (v ? (d.education[index]!.start = v) : delete d.education[index]!.start)))}
              {field('Fim', education.end, (v) => update((d) => void (v ? (d.education[index]!.end = v) : delete d.education[index]!.end)))}
              <label>
                Estado
                <select value={education.status ?? ''} onChange={(e) => update((d) => void (e.target.value ? (d.education[index]!.status = e.target.value as never) : delete d.education[index]!.status))}>
                  <option value="">Não indicado</option>
                  <option value="in_progress">Em curso</option>
                  <option value="completed">Concluído</option>
                  <option value="expected">Conclusão prevista</option>
                </select>
              </label>
              {bubbleList('Módulos (um por linha)', education.modules, (v) => update((d) => void (d.education[index]!.modules = v)))}
              {field('Notas', education.notes, (v) => update((d) => void (v ? (d.education[index]!.notes = v) : delete d.education[index]!.notes)))}
            </div>
            <div className="buttons">
              <button type="button" className="plain" onClick={() => update((d) => move(d.education, index, -1))}>↑</button>
              <button type="button" className="plain" onClick={() => update((d) => move(d.education, index, 1))}>↓</button>
              <button type="button" className="plain" onClick={() => update((d) => void d.education.splice(index, 1))}>Remover</button>
            </div>
          </details>
        ))}
        <button type="button" className="plain" onClick={() => update((d) => d.education.push({ id: createId('education'), degree: '', modules: [] }))}>+ Adicionar formação</button>
      </section>

      <section>
        <h3>Idiomas</h3>
        {p.languages.map((language, index) => (
          <div key={language.id} className="row">
            <div className="fields">
              {field('Idioma *', language.language, (v) => update((d) => void (d.languages[index]!.language = v)), `languages.${index}.language`)}
              {field('Nível', language.level, (v) => update((d) => void (v ? (d.languages[index]!.level = v) : delete d.languages[index]!.level)))}
              {field('Certificação', language.certification, (v) => update((d) => void (v ? (d.languages[index]!.certification = v) : delete d.languages[index]!.certification)))}
              {checkbox('Autoavaliação', language.selfAssessment, (v) => update((d) => void (d.languages[index]!.selfAssessment = v)))}
              {field('Notas', language.notes, (v) => update((d) => void (v ? (d.languages[index]!.notes = v) : delete d.languages[index]!.notes)))}
            </div>
            <button type="button" className="plain" onClick={() => update((d) => void d.languages.splice(index, 1))}>Remover</button>
          </div>
        ))}
        <button type="button" className="plain" onClick={() => update((d) => d.languages.push({ id: createId('language'), language: '', selfAssessment: false }))}>+ Adicionar idioma</button>
      </section>

      <section>
        <h3>Modelo e preferências de geração</h3>
        <p>
          O modelo HTML/CSS e as fontes são fixos pela aplicação (A4, uma página, texto pesquisável e links
          clicáveis). A IA nunca altera o modelo nem inventa factos.
        </p>
        <ul>
          {(Object.entries(modeInfo) as [CvMode, string][]).map(([mode, text]) => (
            <li key={mode}>{text}</li>
          ))}
        </ul>
        <p>
          Códigos de função disponíveis: <small>{ROLES.join(', ')}</small>
        </p>
        <p>
          Códigos de tecnologia disponíveis: <small>{TECHNOLOGIES.slice(0, 18).join(', ')}…</small>
        </p>
      </section>

      <p role="status">{message}</p>
      <button disabled={busy || photoBusy}>{busy ? 'A guardar…' : 'Guardar perfil de CV'}</button>
    </form>
  );
}
