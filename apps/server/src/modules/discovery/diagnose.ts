import { requiredExperience, type CandidateProfile, type Match, type Opportunity } from '@jobfinder/shared';
import type { Database } from '../../database/client.ts';
import { MATCH_VERSION } from './match.ts';
import { inbox } from './store.ts';

export type CoverageBucket = '0-24' | '25-49' | '50-74' | '75-100' | 'unknown';

export interface Diagnosis {
  matchVersion: number;
  generatedAt: number;
  candidates: number;
  analysis: {
    missing: number;
    pending: number;
    processing: number;
    analysed: number;
    partial: number;
    failed: number;
    unavailable: number;
    retryScheduled: number;
    manualReview: number;
  };
  coverage: Record<CoverageBucket, number>;
  bySource: { source: string; total: number; best: number; excluded: number }[];
  byState: Record<Opportunity['state'], number>;
  match: Record<Match['status'], number>;
  eligibility: Record<Match['eligibility'], number>;
  seniority: { code: string; count: number }[];
  experience: { none: number; within: number; stretch: number; fourPlus: number; unknown: number };
  topExclusions: { label: string; count: number }[];
  topQuestions: { label: string; count: number }[];
  analysisFailures: { reason: string; count: number }[];
}

const coverageBucket = (value: number | null): CoverageBucket =>
  value === null || value === undefined
    ? 'unknown'
    : value < 25
      ? '0-24'
      : value < 50
        ? '25-49'
        : value < 75
          ? '50-74'
          : '75-100';

function ranked(counts: Map<string, number>, limit = 8) {
  return [...counts]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, limit)
    .map(([label, count]) => ({ label, count }));
}

/**
 * Aggregated, read-only diagnosis. It returns counts and fixed codes only: never titles,
 * descriptions, contacts, profile fields or raw provider responses.
 */
export function diagnose(
  db: Database,
  candidate: CandidateProfile | undefined,
  now: number,
  years = 0,
): Diagnosis {
  const box = inbox(db, candidate, now);
  const items = box.items;
  const match: Record<Match['status'], number> = {
    recommended: 0,
    good_match: 0,
    stretch: 0,
    review_required: 0,
    incomplete: 0,
    excluded: 0,
    not_recommended: 0,
  };
  const eligibility: Record<Match['eligibility'], number> = {
    eligible: 0,
    stretch: 0,
    excluded: 0,
    unknown: 0,
  };
  const byState: Record<Opportunity['state'], number> = { new: 0, saved: 0, applied: 0, ignored: 0 };
  const coverage: Record<CoverageBucket, number> = {
    '0-24': 0,
    '25-49': 0,
    '50-74': 0,
    '75-100': 0,
    unknown: 0,
  };
  const sources = new Map<string, { source: string; total: number; best: number; excluded: number }>();
  const seniorities = new Map<string, number>();
  const exclusions = new Map<string, number>();
  const questions = new Map<string, number>();
  const failures = new Map<string, number>();
  const experience = { none: 0, within: 0, stretch: 0, fourPlus: 0, unknown: 0 };

  for (const item of items) {
    byState[item.state]++;
    match[item.match.status]++;
    eligibility[item.match.eligibility]++;
    coverage[coverageBucket(item.match.coverage)]++;
    const bucket = sources.get(item.source) ?? { source: item.source, total: 0, best: 0, excluded: 0 };
    bucket.total++;
    if (item.match.status === 'recommended' || item.match.status === 'good_match') bucket.best++;
    if (item.match.status === 'excluded') bucket.excluded++;
    sources.set(item.source, bucket);
    seniorities.set(item.details.seniority, (seniorities.get(item.details.seniority) ?? 0) + 1);
    for (const label of item.match.exclusions) exclusions.set(label, (exclusions.get(label) ?? 0) + 1);
    for (const label of item.match.questions) questions.set(label, (questions.get(label) ?? 0) + 1);
    const mandatory = requiredExperience(item.details);
    if (mandatory.kind === 'unknown' || (mandatory.kind === 'known' && mandatory.unknown)) experience.unknown++;
    else if (mandatory.kind === 'none' || mandatory.min <= years) experience.none++;
    else if (mandatory.min >= 4) experience.fourPlus++;
    else experience.stretch++;
    if (item.analysis?.failureReason)
      failures.set(item.analysis.failureReason, (failures.get(item.analysis.failureReason) ?? 0) + 1);
  }

  return {
    matchVersion: MATCH_VERSION,
    generatedAt: now,
    candidates: items.length,
    analysis: {
      missing: items.filter((item) => !item.analysis).length,
      pending: box.analysis.pending,
      processing: box.analysis.processing,
      analysed: box.analysis.analysed,
      partial: box.analysis.partial,
      failed: box.analysis.failed,
      unavailable: box.analysis.unavailable,
      retryScheduled: box.analysis.retryScheduled,
      manualReview: box.analysis.manualReview,
    },
    coverage,
    bySource: [...sources.values()].sort(
      (a, b) => b.total - a.total || (a.source < b.source ? -1 : 1),
    ),
    byState,
    match,
    eligibility,
    seniority: [...seniorities]
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .map(([code, count]) => ({ code, count })),
    experience,
    topExclusions: ranked(exclusions),
    topQuestions: ranked(questions),
    analysisFailures: ranked(failures, 10).map(({ label, count }) => ({ reason: label, count })),
  };
}

const line = (label: string, value: string | number) => `${label}: ${value}`;

export function formatDiagnosis(d: Diagnosis): string {
  const rows = [
    'JobFinder — diagnóstico local (somente leitura)',
    `Algoritmo de correspondência: v${d.matchVersion} · ${new Date(d.generatedAt).toISOString()}`,
    line('Oportunidades', d.candidates),
    line('Estados', `novas ${d.byState.new} · guardadas ${d.byState.saved} · candidaturas ${d.byState.applied} · ignoradas ${d.byState.ignored}`),
    '',
    'Análise da descrição',
    line('  Sem registo de análise', d.analysis.missing),
    line('  Pendentes', d.analysis.pending),
    line('  Em análise', d.analysis.processing),
    line('  Analisadas', d.analysis.analysed),
    line('  Parciais', d.analysis.partial),
    line('  Falhadas', d.analysis.failed),
    line('  Indisponíveis na fonte', d.analysis.unavailable),
    line('  A repetir', d.analysis.retryScheduled),
    line('  Confirmação manual', d.analysis.manualReview),
    line(
      '  Cobertura da análise',
      `0–24% ${d.coverage['0-24']} · 25–49% ${d.coverage['25-49']} · 50–74% ${d.coverage['50-74']} · 75–100% ${d.coverage['75-100']} · desconhecida ${d.coverage.unknown}`,
    ),
    '',
    'Correspondência (a cobertura da análise não é compatibilidade)',
    line('  Excelentes oportunidades', d.match.recommended),
    line('  Boas oportunidades', d.match.good_match),
    line('  Progressão', d.match.stretch),
    line('  Requisitos por confirmar', d.match.review_required),
    line('  Incompletas', d.match.incomplete),
    line('  Excluídas', d.match.excluded),
    line('  Vale a pena tentar', d.match.not_recommended),
    line(
      'Elegibilidade',
      `elegível ${d.eligibility.eligible} · progressão ${d.eligibility.stretch} · excluída ${d.eligibility.excluded} · por confirmar ${d.eligibility.unknown}`,
    ),
    line(
      'Experiência obrigatória',
      `sem exigência ${d.experience.none} · 1–3 anos ${d.experience.stretch} · 4+ anos ${d.experience.fourPlus} · por confirmar ${d.experience.unknown}`,
    ),
    '',
    'Fontes (total · melhores · excluídas)',
    ...d.bySource.map((s) => `  ${s.source}: ${s.total} · ${s.best} · ${s.excluded}`),
    '',
    'Senioridade detetada',
    ...d.seniority.map((s) => `  ${s.code}: ${s.count}`),
    '',
    'Principais exclusões',
    ...(d.topExclusions.length ? d.topExclusions.map((e) => `  ${e.count} × ${e.label}`) : ['  (nenhuma)']),
    '',
    'Perguntas mais frequentes',
    ...(d.topQuestions.length ? d.topQuestions.map((q) => `  ${q.count} × ${q.label}`) : ['  (nenhuma)']),
    '',
    'Falhas de análise',
    ...(d.analysisFailures.length
      ? d.analysisFailures.map((f) => `  ${f.count} × ${f.reason}`)
      : ['  (nenhuma)']),
  ];
  return rows.join('\n');
}
