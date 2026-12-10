import { type HealthResponse, healthResponseSchema } from '@jobfinder/shared';

export type HealthView = { kind: 'loaded'; health: HealthResponse } | { kind: 'unauthorised' } | { kind: 'unreachable' };

export interface HealthRow {
  label: string;
  text: string;
  tone: 'good' | 'bad' | 'neutral';
}

export async function fetchHealth(fetchFn: typeof fetch = fetch): Promise<HealthView> {
  try {
    const response = await fetchFn('/api/v1/health', { signal: AbortSignal.timeout(10_000) });
    if (response.status === 401 || response.status === 403) return { kind: 'unauthorised' };
    return { kind: 'loaded', health: healthResponseSchema.parse(await response.json()) };
  } catch {
    return { kind: 'unreachable' };
  }
}

export function describeHealth(view: HealthView): HealthRow[] {
  return [
    { label: 'Servidor', ...describeServer(view) },
    { label: 'Base de dados', ...describeDatabase(view) },
    { label: 'Processamento', ...describeWorker(view) },
  ];
}

type State = Omit<HealthRow, 'label'>;
const UNKNOWN: State = { text: 'Desconhecido', tone: 'neutral' };

function describeServer(view: HealthView): State {
  if (view.kind === 'unreachable') return { text: 'Indisponível', tone: 'bad' };
  if (view.kind === 'unauthorised') return { text: 'Acesso recusado', tone: 'bad' };
  return { text: 'Disponível', tone: 'good' };
}

function describeDatabase(view: HealthView): State {
  if (view.kind !== 'loaded') return UNKNOWN;
  return view.health.database.ok ? { text: 'Disponível', tone: 'good' } : { text: 'Com erro', tone: 'bad' };
}

function describeWorker(view: HealthView): State {
  // The worker's state is read from the database, so without it nothing is known.
  if (view.kind !== 'loaded' || !view.health.database.ok) return UNKNOWN;
  const { state, lastBeatAt } = view.health.worker;
  if (state === 'running') return { text: 'Em execução', tone: 'good' };
  if (state === 'never_seen') return { text: 'Ainda não iniciado', tone: 'neutral' };
  if (lastBeatAt === null) return { text: 'Sem resposta', tone: 'bad' };
  return { text: `Sem resposta desde ${lisbonTime.format(new Date(lastBeatAt))}`, tone: 'bad' };
}

const lisbonTime = new Intl.DateTimeFormat('pt-PT', {
  timeZone: 'Europe/Lisbon',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
