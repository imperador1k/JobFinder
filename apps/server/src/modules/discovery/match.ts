import { requiredExperience, type CandidateMatchingEvidence, type Details, type Match, type Preferences } from '@jobfinder/shared';

const minutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));

/**
 * Changes whenever the interpretation of a vacancy changes. Matching is derived from the stored
 * details on every read, so a new version is applied automatically without a database migration.
 */
export const MATCH_VERSION = 3;

/** Career stages compatible with a final-year student looking for a first IT role. */
const JUNIOR_SENIORITIES = [
  'INTERNSHIP',
  'TRAINEE',
  'ENTRY_LEVEL',
  'GRADUATE',
  'ASSOCIATE',
  'ENGINEER_I',
  'LEVEL_1',
  'JUNIOR',
];
/** Confirmed leadership or expert roles are hard incompatibilities. */
const HARD_SENIORITIES = ['SENIOR', 'STAFF', 'LEAD', 'PRINCIPAL', 'MANAGER', 'DIRECTOR'];
/** Intermediate roles are not incompatible, but never a best match for a beginner. */
const MID_SENIORITIES = ['MID', 'ENGINEER_II', 'ENGINEER_III', 'LEVEL_2', 'LEVEL_3'];

export function isJuniorSeniority(seniority: Details['seniority']): boolean {
  return JUNIOR_SENIORITIES.includes(seniority);
}

/**
 * Points are normalised only over observed criteria. Unknowns never earn points.
 *
 * A missing value has one of two consequences:
 * - blocking: eligibility itself is unknown (role, career stage, mandatory experience, work model,
 *   office district when required, remote hiring in Portugal). The vacancy cannot become a
 *   confirmed recommendation.
 * - informational: salary, schedule, contract or final-year preference are not stated. They are
 *   shown as questions and lower coverage, but never remove an otherwise suitable junior role
 *   from the main dashboard.
 */
export function evaluate(d: Details, p: Preferences, evidence?: CandidateMatchingEvidence): Match {
  const reasons: string[] = [],
    questions: string[] = [],
    exclusions: string[] = [];
  let coverage = 0,
    points = 0,
    blocking = false;
  function assess(weight: number, fraction: number | null, why: string, missing: string, isBlocking = false) {
    if (fraction === null) {
      questions.push(missing);
      if (isBlocking) blocking = true;
      return;
    }
    coverage += weight;
    points += weight * fraction;
    reasons.push(why + ' — ' + Math.round(weight * fraction) + '/' + weight);
  }

  const direct = evidence?.skills ?? [];
  const professional = evidence?.professionalSkills ?? [];
  const projects = evidence?.projectSkills ?? [];
  // Preference-selected skills are interests, not evidence. With an approved profile they earn
  // only a small fraction, below project evidence; without one they remain the only local signal.
  const preferenceWeight = evidence ? 0.3 : 1;
  const skillFractions = d.skills.map((skill) =>
    professional.includes(skill)
      ? 1
      : direct.includes(skill)
        ? 0.8
        : projects.includes(skill)
          ? 0.6
          : p.skills.includes(skill)
            ? preferenceWeight
            : 0,
  );
  const evidencedSkills = d.skills.filter(
    (skill) => professional.includes(skill) || direct.includes(skill) || projects.includes(skill),
  );
  const preferenceOnly = d.skills.filter(
    (skill) => !evidencedSkills.includes(skill) && p.skills.includes(skill),
  );
  const roleFraction = d.role === null ? null : Number(p.roles.includes(d.role));
  const roleMismatch = d.role !== null && roleFraction === 0;
  const technicalObserved = (roleFraction === null ? 0 : 40) + (skillFractions.length ? 60 : 0);
  const technicalPoints =
    (roleFraction === null ? 0 : 40 * roleFraction) +
    (skillFractions.length
      ? (60 * skillFractions.reduce<number>((sum, fraction) => sum + fraction, 0)) / skillFractions.length
      : 0);
  const technicalCoverage = Math.round((technicalObserved * 100) / 100);
  const technicalRelevance = technicalObserved ? Math.round((technicalPoints * 100) / technicalObserved) : null;

  assess(
    15,
    roleFraction,
    d.role && p.roles.includes(d.role) ? 'Função pretendida' : 'Outra função',
    'Confirmar função',
    true,
  );
  assess(
    15,
    d.skills.length
      ? skillFractions.reduce<number>((sum, fraction) => sum + fraction, 0) / d.skills.length
      : null,
    evidencedSkills.length +
      ' de ' +
      d.skills.length +
      ' competências com evidência' +
      (preferenceOnly.length ? '; ' + preferenceOnly.length + ' apenas por preferência' : ''),
    'Identificar competências',
  );
  const senior = HARD_SENIORITIES.includes(d.seniority);
  const mid = MID_SENIORITIES.includes(d.seniority);
  if (senior) exclusions.push('Função sénior ou de liderança');
  const seniorityFraction = d.seniority === 'UNKNOWN' ? null : senior ? 0 : mid ? 0.5 : 1;
  assess(10, seniorityFraction, 'Senioridade', 'Confirmar senioridade', true);

  const mandatory = requiredExperience(d);
  const mandatoryMin = mandatory.kind === 'known' ? mandatory.min : null;
  const unconfirmedExperience =
    mandatory.kind === 'unknown' || (mandatory.kind === 'known' && mandatory.unknown);
  const stretchExperience = mandatoryMin !== null && mandatoryMin > p.years && mandatoryMin < 4;
  const excludedExperience = mandatoryMin !== null && mandatoryMin >= 4;
  if (excludedExperience) exclusions.push('Exige quatro ou mais anos de experiência profissional');
  if (mandatoryMin !== null && mandatoryMin > p.years)
    questions.push('Experiência obrigatória superior à profissional declarada');
  if (mandatory.kind === 'known' && mandatory.unknown) questions.push('Confirmar experiência mínima');
  if (unconfirmedExperience) blocking = true;
  // Preferred and optional years are information only: they never block or subtract points.
  assess(
    5,
    mandatory.kind === 'known' ? Number(mandatory.min <= p.years) : mandatory.kind === 'none' ? 1 : null,
    'Experiência profissional',
    'Confirmar experiência mínima',
    mandatory.kind === 'unknown',
  );

  if (d.finalYear === 'no') exclusions.push('Não admite finalistas. Verificar data de entrada');
  assess(
    5,
    d.finalYear === 'unknown' ? null : Number(d.finalYear === 'yes'),
    'Admite finalistas',
    'Confirmar se aceita finalistas',
  );

  if (d.hours === 'rotating') exclusions.push('Turnos rotativos obrigatórios');
  if (d.hours === 'night') exclusions.push('Trabalho noturno obrigatório');
  if (d.hours === 'regular_on_call') exclusions.push('Prevenção regular obrigatória');
  if (d.workload === 'unknown') questions.push('Confirmar carga horária');
  const exams = d.period === 'exams_only' || d.period === 'both';
  if (exams) questions.push('Janeiro e fevereiro sem aulas. Cruzar os dias de exame com o horário');
  if (d.period === 'unknown') questions.push('Confirmar período de trabalho');
  const travel = d.model === 'remote' ? 0 : p.commute;
  const arrival = d.end ? minutes(d.end) + travel : null;
  if (d.period !== 'exams_only' && d.model !== 'remote' && !travel)
    questions.push('Confirmar tempo de deslocação até às aulas');
  const classes = d.period === 'classes' || d.period === 'both';
  if (arrival !== null && classes) {
    if (arrival > minutes(p.practicalStart)) questions.push('Conflito com aulas práticas. Negociar a saída');
    else if (arrival > minutes(p.classStart))
      questions.push('Pode exigir faltar à parte teórica. Confirmar antes de aceitar');
  }
  const schedule =
    arrival === null || d.hours === 'unknown' || !classes || (d.model !== 'remote' && !travel)
      ? null
      : d.hours !== 'fixed' || arrival > minutes(p.practicalStart)
        ? 0
        : arrival > minutes(p.classStart)
          ? 0.5
          : 1;
  assess(20, schedule, 'Horário e deslocação', 'Confirmar horário fixo e disponibilidade');

  if (d.model !== 'unknown' && !p.models.includes(d.model)) exclusions.push('Regime fora das preferências');
  if (d.model === 'remote' && d.portugal === 'no') exclusions.push('Não permite trabalhar a partir de Portugal');
  if (d.model === 'remote' && d.portugal === 'unknown') questions.push('Confirmar contratação em Portugal');
  if (['hybrid', 'on_site'].includes(d.model) && d.district && !p.districts.includes(d.district))
    exclusions.push('Distrito fora da área pretendida');
  const locationConfirmed =
    d.model !== 'unknown' &&
    (d.model === 'remote' ? d.portugal === 'yes' : d.district !== null);
  assess(
    15,
    locationConfirmed
      ? d.model === 'remote'
        ? 1
        : d.model === 'hybrid'
          ? 0.85
          : 0.6
      : null,
    'Regime e localização',
    'Confirmar regime e localização',
    !locationConfirmed,
  );

  if (d.paid === 'no') exclusions.push('Trabalho não remunerado');
  if (d.minimumConfirmed === 'no') exclusions.push('Abaixo do mínimo aplicável confirmado');
  if (d.contract === 'services') questions.push('Prestação de serviços. Verificar condições');
  assess(5, d.contract ? Number(d.contract !== 'services') : null, 'Tipo de contrato', 'Confirmar contrato');
  assess(
    10,
    d.paid === 'yes' && d.minimumConfirmed === 'yes' ? 1 : null,
    'Remuneração confirmada',
    'Verificar salário-base, carga horária e mínimo aplicável',
  );

  const score = exclusions.length || !d.role || coverage < 60 ? null : Math.round((points * 100) / coverage);
  if (!exclusions.length && score === null)
    questions.unshift('Sem pontuação até conhecer a função e pelo menos 60% dos critérios');
  const eligibility = exclusions.length
    ? 'excluded'
    : unconfirmedExperience
      ? 'unknown'
      : stretchExperience || mid
        ? 'stretch'
        : blocking
          ? 'unknown'
          : 'eligible';
  const status = exclusions.length
    ? 'excluded'
    : unconfirmedExperience
      ? score === null
        ? 'incomplete'
        : 'review_required'
      : stretchExperience || mid
        ? 'stretch'
        : score === null
          ? 'incomplete'
          : blocking
            ? 'review_required'
            : roleMismatch
              ? 'not_recommended'
              : score >= 85 && coverage >= 80
                ? 'recommended'
                : score >= 65
                  ? 'good_match'
                  : 'not_recommended';
  return { score, coverage, technicalRelevance, technicalCoverage, eligibility, status, reasons, questions, exclusions };
}
