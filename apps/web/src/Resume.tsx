import { useEffect, useState } from 'react';
import { profileSchema, type Profile } from '@jobfinder/shared';

// Editable examples based on public projects. Personal identifiers are entered locally.
const starter: Profile = {
  name: '',
  email: '',
  github: '',
  linkedin: '',
  location: 'Portugal',
  education: 'BSc in Computer Engineering, Instituto Politécnico de Tomar · Expected July 2027',
  languages: 'Portuguese (native), English (B1–B2, self-assessed)',
  freelance: 'Developed responsive websites for independent clients using HTML, CSS, JavaScript and React.',
  headlines: [
    {
      title: 'Computer Engineering Student | Backend Development',
      summary:
        'Final-year Computer Engineering student building TypeScript applications. I enjoy designing APIs, testing failure cases and making data processing reliable.',
      tags: ['SOFTWARE_DEVELOPMENT', 'BACKEND_DEVELOPMENT', 'NODEJS', 'TYPESCRIPT'],
    },
    {
      title: 'Computer Engineering Student | Linux & IT Operations',
      summary:
        'Final-year Computer Engineering student running a personal Linux homelab. I use logs and network diagnostics to investigate problems with services, permissions and connectivity.',
      tags: [
        'IT_OPERATIONS',
        'SYSTEMS_ADMINISTRATION',
        'LINUX_ADMINISTRATION',
        'LINUX',
        'DEVOPS',
        'CLOUD_ENGINEERING',
        'INFRASTRUCTURE',
        'NETWORK_ENGINEERING',
      ],
    },
    {
      title: 'Computer Engineering Student | Application Support',
      summary:
        'I enjoy reproducing software issues, checking service logs and testing fixes. My personal projects combine application development with hands-on Linux troubleshooting.',
      tags: ['TECHNICAL_SUPPORT', 'APPLICATION_SUPPORT'],
    },
  ],
  skills: [
    {
      group: 'Development',
      text: 'TypeScript, JavaScript, Node.js, Fastify, React, Next.js, REST APIs',
      tags: ['NODEJS', 'TYPESCRIPT', 'BACKEND_DEVELOPMENT', 'SOFTWARE_DEVELOPMENT'],
    },
    {
      group: 'Systems & data',
      text: 'Linux, Docker Compose, DNS, PostgreSQL, SQLite, Drizzle ORM',
      tags: [
        'LINUX',
        'DNS',
        'DOCKER',
        'POSTGRESQL',
        'LINUX_ADMINISTRATION',
        'IT_OPERATIONS',
        'TECHNICAL_SUPPORT',
        'APPLICATION_SUPPORT',
      ],
    },
    { group: 'Tools', text: 'Git, GitHub, Vitest, Playwright, Zod', tags: ['GIT'] },
  ],
  projects: [
    {
      name: 'JobFinder',
      stack: 'TypeScript, Fastify, SQLite, React',
      bullets: [
        'Built a local job search tool that deduplicates listings and ranks opportunities using explicit preferences. Added regression tests for interrupted imports.',
      ],
      tags: ['BACKEND_DEVELOPMENT', 'NODEJS', 'TYPESCRIPT', 'SOFTWARE_DEVELOPMENT'],
    },
    {
      name: 'ADEGA',
      stack: 'Android, Linux, TLS',
      bullets: [
        'Traced flickering controls to a background session renewal and tested that a delayed response cannot block user input.',
      ],
      tags: ['APPLICATION_SUPPORT', 'SOFTWARE_DEVELOPMENT', 'LINUX', 'TECHNICAL_SUPPORT'],
    },
    {
      name: 'Faro',
      stack: 'TypeScript, Next.js, PostgreSQL, Tauri, Capacitor',
      bullets: [
        'Developed a language learning application with a shared reading experience across the web, desktop and Android.',
      ],
      tags: ['BACKEND_DEVELOPMENT', 'TYPESCRIPT', 'POSTGRESQL', 'REACT'],
    },
    {
      name: 'Personal homelab',
      stack: 'Linux, Nextcloud, Pi-hole, Tailscale',
      bullets: [
        'Maintain self-hosted services and investigate DNS, configuration and permissions issues using logs and command-line tools.',
      ],
      tags: [
        'LINUX',
        'LINUX_ADMINISTRATION',
        'IT_OPERATIONS',
        'DEVOPS',
        'SYSTEMS_ADMINISTRATION',
        'TECHNICAL_SUPPORT',
        'INFRASTRUCTURE',
        'DNS',
        'NETWORK_ENGINEERING',
      ],
    },
    {
      name: 'Línguas de Gato',
      stack: 'English practice',
      bullets: ['Designed exercises and evaluated AI-assisted feedback using my own English practice sessions.'],
      tags: ['APPLICATION_SUPPORT'],
    },
  ],
};
const fields = {
  name: 'Nome',
  email: 'Email',
  github: 'GitHub (utilizador)',
  linkedin: 'LinkedIn (identificador após /in/)',
  location: 'Localização',
  education: 'Formação',
  languages: 'Idiomas',
  freelance: 'Trabalho freelance',
};
export function Resume({ done }: { done: () => void }) {
  const [p, set] = useState<Profile>();
  const [message, tell] = useState('');
  const [saving, wait] = useState(false);
  useEffect(() => {
    const c = new AbortController();
    fetch('/api/v1/profile', { signal: c.signal })
      .then(async (res) => {
        if (!res.ok) throw Error();
        const data = await res.json();
        if (!c.signal.aborted) set(data.profile === null ? starter : profileSchema.parse(data.profile));
      })
      .catch(() => {
        if (!c.signal.aborted) tell('Não foi possível abrir o perfil. Confirma o ficheiro local.');
      });
    return () => c.abort();
  }, []);
  if (!p) return <p>{message || 'A abrir perfil…'}</p>;
  function input(title: string, value: string, change: (text: string) => void) {
    return (
      <label key={title}>
        {title}
        {['Development', 'Systems & data'].includes(title) ||
        ['Resumo', 'Formação', 'Trabalho freelance', 'Descrição'].includes(title) ? (
          <textarea rows={3} value={value} onChange={(e) => change(e.target.value)} />
        ) : (
          <input value={value} onChange={(e) => change(e.target.value)} />
        )}
      </label>
    );
  }
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const result = profileSchema.safeParse(p);
        if (!result.success) {
          tell('Verifica os campos obrigatórios, o email e os identificadores sem URL.');
          return;
        }
        wait(true);
        try {
          const res = await fetch('/api/v1/profile', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(result.data),
          });
          if (!res.ok) throw Error();
          done();
        } catch {
          tell('Erro ao guardar o perfil.');
        } finally {
          wait(false);
        }
      }}
    >
      <h2>O meu CV</h2>
      <p>
        Revê o modelo antes de guardar. Os contactos e textos ficam na pasta privada da aplicação. O CV usa o
        resumo mais próximo da função e até quatro projetos.
      </p>
      <div className="fields">
        {(Object.keys(fields) as (keyof typeof fields)[]).map((k) =>
          input(fields[k], p[k], (v) => set({ ...p, [k]: v })),
        )}
      </div>
      <h3>Resumos por função</h3>
      {p.headlines.map((h, i) => (
        <details key={i}>
          <summary>{h.title || 'Resumo'}</summary>
          {input('Título', h.title, (title) =>
            set({ ...p, headlines: p.headlines.map((x) => (x === h ? { ...x, title } : x)) }),
          )}
          {input('Resumo', h.summary, (summary) =>
            set({ ...p, headlines: p.headlines.map((x) => (x === h ? { ...x, summary } : x)) }),
          )}
        </details>
      ))}
      <h3>Competências</h3>
      {p.skills.map((s, i) => (
        <div key={i}>
          {input(s.group, s.text, (text) =>
            set({ ...p, skills: p.skills.map((x) => (x === s ? { ...x, text } : x)) }),
          )}
        </div>
      ))}
      <h3>Projetos pessoais</h3>
      {p.projects.map((pr, i) => (
        <details key={i}>
          <summary>{pr.name}</summary>
          {input('Tecnologias', pr.stack, (stack) =>
            set({ ...p, projects: p.projects.map((x) => (x === pr ? { ...x, stack } : x)) }),
          )}
          {pr.bullets.map((b, j) => (
            <div key={j}>
              {input('Descrição', b, (v) =>
                set({
                  ...p,
                  projects: p.projects.map((x) =>
                    x === pr ? { ...x, bullets: x.bullets.map((line, k) => (k === j ? v : line)) } : x,
                  ),
                }),
              )}
            </div>
          ))}
          {p.projects.length > 1 && (
            <button
              type="button"
              className="plain"
              onClick={() => set({ ...p, projects: p.projects.filter((x) => x !== pr) })}
            >
              Retirar projeto
            </button>
          )}
        </details>
      ))}
      <label className="check">
        <input type="checkbox" required />
        Confirmo que revi os textos e que os dados são verdadeiros.
      </label>
      <p role="status">{message}</p>
      <button disabled={saving}>Guardar perfil de CV</button>
    </form>
  );
}
