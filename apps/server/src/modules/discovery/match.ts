import type { CandidateMatchingEvidence, Details, Match, Preferences } from '@jobfinder/shared';

const minutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));

/** Points are normalised only over observed criteria. Unknowns always block recommendation. */
export function evaluate(d: Details, p: Preferences, evidence?: CandidateMatchingEvidence): Match {
  const reasons: string[] = [],
    questions: string[] = [],
    exclusions: string[] = [];
  let coverage = 0,
    points = 0;
  function assess(weight: number, fraction: number | null, why: string, missing: string) {
    if (fraction === null) return void questions.push(missing);
    coverage += weight;
    points += weight * fraction;
    reasons.push(why + ' · ' + Math.round(weight * fraction) + '/' + weight);
  }

  const direct = evidence?.skills ?? [];
  const professional = evidence?.professionalSkills ?? [];
  const projects = evidence?.projectSkills ?? [];
  const skillFractions = d.skills.map((skill) =>
    professional.includes(skill)
      ? 1
      : direct.includes(skill)
        ? 0.8
        : projects.includes(skill)
          ? 0.6
          : p.skills.includes(skill)
            ? 1
            : 0,
  );
  assess(
    15,
    d.role === null ? null : Number(p.roles.includes(d.role)),
    d.role && p.roles.includes(d.role) ? 'Função pretendida' : 'Outra função',
    'Confirmar função',
  );
  assess(
    15,
    d.skills.length
      ? skillFractions.reduce<number>((sum, fraction) => sum + fraction, 0) / d.skills.length
      : null,
    d.skills.filter((skill) =>
      professional.includes(skill) || direct.includes(skill) || projects.includes(skill) || p.skills.includes(skill),
    ).length +
      ' de ' +
      d.skills.length +
      ' competências com evidência',
    'Identificar competências',
  );
  const senior = ['SENIOR', 'LEAD'].includes(d.seniority);
  if (senior) exclusions.push('Função sénior ou de liderança');
  assess(
    10,
    d.seniority === 'UNKNOWN' ? null : senior || d.seniority === 'MID' ? 0 : 1,
    'Senioridade',
    'Confirmar senioridade',
  );
  assess(
    5,
    d.finalYear === 'unknown' ? null : Number(d.finalYear === 'yes'),
    'Admite finalistas',
    'Confirmar se aceita finalistas',
  );
  assess(
    5,
    d.yearsRequired === null ? null : Number(d.yearsRequired <= p.years),
    'Experiência profissional',
    'Confirmar experiência mínima',
  );
  if (d.yearsRequired !== null && d.yearsRequired > p.years)
    questions.push('Experiência exigida superior à profissional declarada');
  if (d.yearsRequired !== null && d.yearsRequired >= 4)
    exclusions.push('Exige quatro ou mais anos de experiência profissional');
  if (d.finalYear === 'no') questions.push('Não admite finalistas. Verificar data de entrada');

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
  assess(
    15,
    d.model === 'unknown' || (d.model === 'remote' ? d.portugal !== 'yes' : !d.district)
      ? null
      : d.model === 'remote'
        ? 1
        : d.model === 'hybrid'
          ? 0.85
          : 0.6,
    'Regime e localização',
    'Confirmar regime e localização',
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
  const status = exclusions.length
    ? 'excluded'
    : score === null
      ? 'incomplete'
      : questions.length
        ? 'review_required'
        : score >= 85
          ? 'recommended'
          : score >= 65
            ? 'good_match'
            : 'not_recommended';
  return { score, coverage, status, reasons, questions, exclusions };
}
