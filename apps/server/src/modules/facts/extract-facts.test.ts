// Every advertisement here is invented, and so is every name.
import { describe, expect, test } from 'vitest';
import { completenessOf, extractFacts, MAX_TEXT_LENGTH } from './extract-facts.ts';
import { jobFactsSchema, UNKNOWN_FACTS } from './facts.ts';
import * as taxonomy from './taxonomy.ts';
import { defaults, emptyDetails } from '@jobfinder/shared';
import { evaluate } from '../discovery/match.ts';

const extract = (title: string, description = '') => extractFacts({ title, description });

const portugueseAd = [
  'Somos uma equipa pequena que dá apoio a escolas da região.',
  'Responsabilidades:',
  '- Apoio aos utilizadores e gestão de tickets',
  '- Administração de servidores Linux e cópias de segurança',
  'Requisitos:',
  '- Experiência mínima de 1 ano em funções de suporte',
  '- Conhecimentos de Linux (Ubuntu ou Debian) e redes TCP/IP',
  '- Inglês fluente, falado e escrito',
  '- CTESP ou licenciatura em Informática',
  '- Carta de condução',
  'Valorizamos:',
  '- Certificação LPIC-1 ou CCNA',
  '- Docker',
  'Oferecemos:',
  '- Formação em AWS e Kubernetes',
  '- Regime híbrido, com dois dias no escritório',
].join('\n');

test('reads a complete Portuguese advertisement', () => {
  expect(extract('Técnico de Suporte Linux Júnior (m/f)', portugueseAd)).toEqual({
    roles: ['LINUX_ADMINISTRATION', 'TECHNICAL_SUPPORT'],
    seniority: 'JUNIOR',
    experienceRequirements: [
      { area: 'IT_SUPPORT', min: 1, max: null, requirement: 'REQUIRED' },
    ],
    experienceYears: { min: 1, max: null },
    education: [{ code: 'BACHELOR', requirement: 'REQUIRED' }, { code: 'VOCATIONAL', requirement: 'REQUIRED' }],
    technologies: [
      { code: 'DOCKER', requirement: 'PREFERRED' },
      { code: 'LINUX', requirement: 'REQUIRED' },
      { code: 'TCP_IP', requirement: 'REQUIRED' },
    ],
    certifications: [{ code: 'CCNA', requirement: 'PREFERRED' }, { code: 'LPIC_1', requirement: 'PREFERRED' }],
    languages: [{ code: 'ENGLISH', level: 'ADVANCED', requirement: 'REQUIRED' }],
    responsibilities: ['BACKUP_RECOVERY', 'SYSTEM_ADMINISTRATION', 'TICKET_MANAGEMENT', 'USER_SUPPORT'],
    workRequirements: ['DRIVING_LICENCE'],
    workModelsInText: ['HYBRID', 'ON_SITE'],
    adLanguage: 'PORTUGUESE',
  });
});

test('reads a complete English advertisement', () => {
  const ad = [
    "What you'll do",
    '- Monitor our infrastructure and handle incidents for our end users',
    '- Automate routine work with Bash and Python scripts',
    'Requirements',
    '- 2+ years of experience with Linux in production',
    '- Fluent English and basic French',
    'Nice to have',
    '- Kubernetes and Terraform',
    'This is a fully remote position, with on-call rotations once a month.',
  ].join('\n');
  expect(extract('Junior Linux System Administrator', ad)).toMatchObject({
    roles: ['LINUX_ADMINISTRATION', 'SYSTEMS_ADMINISTRATION'],
    seniority: 'JUNIOR',
    experienceRequirements: [
      { area: 'GENERAL', min: 2, max: null, requirement: 'REQUIRED' },
    ],
    experienceYears: { min: 2, max: null },
    technologies: [
      { code: 'BASH', requirement: 'MENTIONED' },
      { code: 'KUBERNETES', requirement: 'PREFERRED' },
      { code: 'LINUX', requirement: 'REQUIRED' },
      { code: 'PYTHON', requirement: 'MENTIONED' },
      { code: 'TERRAFORM', requirement: 'PREFERRED' },
    ],
    languages: [
      { code: 'ENGLISH', level: 'ADVANCED', requirement: 'REQUIRED' },
      { code: 'FRENCH', level: 'BASIC', requirement: 'REQUIRED' },
    ],
    responsibilities: ['INCIDENT_MANAGEMENT', 'MONITORING', 'SCRIPTING_AUTOMATION', 'USER_SUPPORT'],
    workRequirements: ['ON_CALL'],
    workModelsInText: ['REMOTE'],
    adLanguage: 'ENGLISH',
  });
});

test.each([
  ['5+ years of experience', 5, null, 'REQUIRED'],
  ['3-5+ years of experience', 3, 5, 'REQUIRED'],
  ['At least four years of experience', 4, null, 'REQUIRED'],
  ['Minimum of 4 years experience', 4, null, 'REQUIRED'],
  ['2+ years in a similar role', 2, null, 'REQUIRED'],
  ['1-2 years of experience preferred', 1, 2, 'PREFERRED'],
  ['3 years of experience would be a plus', 3, null, 'PREFERRED'],
  ['No previous experience required', 0, null, 'OPTIONAL'],
  ['Recent graduates welcome', 0, null, 'OPTIONAL'],
  ['4 ou mais anos de experiencia', 4, null, 'REQUIRED'],
  ['Experiencia minima de 3 anos', 3, null, 'REQUIRED'],
  ['Entre 2 e 5 anos de experiencia', 2, 5, 'REQUIRED'],
  ['Experiencia valorizada, mas nao obrigatoria', 0, null, 'OPTIONAL'],
  ['Sem experiencia profissional necessaria', 0, null, 'OPTIONAL'],
])('classifies experience requirement %j', (text, min, max, requirement) => {
  const [facts] = [extract('IT Support', 'Requirements:\n' + text)];
  expect(facts.experienceRequirements).toContainEqual(
    expect.objectContaining({ min, max, requirement }),
  );
});

test('preferred years never become a hard requirement and separate work areas are retained', () => {
  const facts = extract(
    'System Engineer II',
    'Requirements:\n5+ years of experience in an IT support environment; 3-5+ years of experience in systems administration.',
  );
  expect(facts).toMatchObject({
    seniority: 'ENGINEER_II',
    experienceRequirements: [
      { area: 'IT_SUPPORT', min: 5, max: null, requirement: 'REQUIRED' },
      { area: 'SYSTEMS_ADMINISTRATION', min: 3, max: 5, requirement: 'REQUIRED' },
    ],
    experienceYears: null,
  });
  const preferred = extract('Support Engineer', 'Nice to have:\n5+ years of experience in IT support.');
  expect(preferred.experienceRequirements[0]?.requirement).toBe('PREFERRED');
});

const sectionHeadingCases: readonly [string, 'REQUIRED' | 'PREFERRED'][] = [
  ['basic qualifications', 'REQUIRED'],
  ['minimum qualifications', 'REQUIRED'],
  ['required qualifications', 'REQUIRED'],
  ['essential qualifications', 'REQUIRED'],
  ['minimum requirements', 'REQUIRED'],
  ['required experience', 'REQUIRED'],
  ['mandatory requirements', 'REQUIRED'],
  ['essential requirements', 'REQUIRED'],
  ['requisitos obrigatórios', 'REQUIRED'],
  ['requisitos mínimos', 'REQUIRED'],
  ['qualificações obrigatórias', 'REQUIRED'],
  ['qualificações mínimas', 'REQUIRED'],
  ['preferred qualifications', 'PREFERRED'],
  ['preferred experience', 'PREFERRED'],
  ['desirable qualifications', 'PREFERRED'],
  ['additional qualifications', 'PREFERRED'],
  ['nice to have', 'PREFERRED'],
  ['bonus points', 'PREFERRED'],
  ['requisitos preferenciais', 'PREFERRED'],
  ['competências valorizadas', 'PREFERRED'],
  ['qualificações preferenciais', 'PREFERRED'],
];

test.each(sectionHeadingCases)('classifies experience under %j as %s in a complete description', (heading, requirement) => {
  const description = [
    'A fictional systems team supports services used across Portugal.',
    '',
    heading.toUpperCase(),
    '',
    '5+ years of experience in systems administration.',
    '',
    'Responsibilities',
    '',
    'Maintain reliable systems and document operational procedures.',
    '',
    'What we offer',
    '',
    'A training budget and a supportive team.',
  ].join('\n');
  const facts = extract('Systems Administrator', description);
  expect(facts.experienceRequirements).toEqual([
    { area: 'SYSTEMS_ADMINISTRATION', min: 5, max: null, requirement },
  ]);
});

test('separates mandatory and preferred experience in a complete multi-section description', () => {
  const description = [
    'A fictional infrastructure team keeps public services available.',
    '',
    'BASIC QUALIFICATIONS',
    '',
    '5+ years of experience in an IT support environment.',
    '3-5+ years of experience in a systems administration/engineering role.',
    '',
    'PREFERRED QUALIFICATIONS',
    '',
    'Experience with additional automation tools.',
    '',
    'ABOUT THE TEAM',
    '',
    'Team members share 5+ years of experience in incident response.',
    '',
    'RESPONSIBILITIES',
    '',
    'Maintain monitoring systems and communicate clearly.',
  ].join('\n');
  const facts = extract('Systems Administrator', description);
  expect(facts.experienceRequirements).toEqual([
    { area: 'GENERAL', min: 5, max: null, requirement: 'UNKNOWN' },
    { area: 'IT_SUPPORT', min: 5, max: null, requirement: 'REQUIRED' },
    { area: 'SYSTEMS_ADMINISTRATION', min: 3, max: 5, requirement: 'REQUIRED' },
  ]);
  expect(evaluate({
    ...emptyDetails,
    role: 'SYSTEMS_ADMINISTRATION',
    experienceRequirements: facts.experienceRequirements,
  }, defaults)).toMatchObject({
    status: 'excluded',
    exclusions: ['Exige quatro ou mais anos de experiência profissional'],
  });
});

test('five preferred years are not excluded', () => {
  const description = [
    'A fictional service team supports internal systems.',
    '',
    'PREFERRED QUALIFICATIONS',
    '',
    '5+ years of experience in systems administration.',
    '',
    'About the team',
    '',
    'We value careful documentation and collaboration.',
  ].join('\n');
  const facts = extract('Systems Administrator', description);
  expect(facts.experienceRequirements).toEqual([
    { area: 'SYSTEMS_ADMINISTRATION', min: 5, max: null, requirement: 'PREFERRED' },
  ]);
  expect(evaluate({
    ...emptyDetails,
    role: 'SYSTEMS_ADMINISTRATION',
    experienceRequirements: facts.experienceRequirements,
  }, defaults).status).not.toBe('excluded');
});

test('one required year remains distinct from five preferred years', () => {
  const description = [
    'A fictional operations team supports a growing platform.',
    '',
    'MINIMUM QUALIFICATIONS',
    '',
    '1 year of experience in IT support.',
    '',
    'DESIRABLE QUALIFICATIONS',
    '',
    '5+ years of experience in systems administration.',
    '',
    'What we offer',
    '',
    'Mentoring and professional development.',
  ].join('\n');
  const facts = extract('Systems Administrator', description);
  expect(facts.experienceRequirements).toEqual([
    { area: 'IT_SUPPORT', min: 1, max: null, requirement: 'REQUIRED' },
    { area: 'SYSTEMS_ADMINISTRATION', min: 5, max: null, requirement: 'PREFERRED' },
  ]);
  expect(evaluate({
    ...emptyDetails,
    role: 'SYSTEMS_ADMINISTRATION',
    experienceRequirements: facts.experienceRequirements,
  }, defaults)).toMatchObject({ status: 'stretch', eligibility: 'stretch', exclusions: [] });
});

test('experience in an unclassified section stays unknown rather than becoming mandatory', () => {
  const description = [
    'A fictional team is hiring a systems administrator.',
    '',
    'ABOUT THE ROLE',
    '',
    '5+ years of experience in an IT environment may be useful context.',
    '',
    'Benefits',
    '',
    'Flexible working hours and a training allowance.',
  ].join('\n');
  const facts = extract('Systems Administrator', description);
  expect(facts.experienceRequirements).toEqual([
    { area: 'GENERAL', min: 5, max: null, requirement: 'UNKNOWN' },
  ]);
  expect(evaluate({
    ...emptyDetails,
    role: 'SYSTEMS_ADMINISTRATION',
    experienceRequirements: facts.experienceRequirements,
  }, defaults).status).not.toBe('excluded');
});

describe('unknown words', () => {
  test('give UNKNOWN and empty lists, never the words themselves', () => {
    const facts = extract('Especialista em Widgets Quânticos', 'Procuramos alguém para trabalhar com o sistema Zorblax e a plataforma Quimera.');
    expect(facts).toEqual({ ...UNKNOWN_FACTS });
  });

  test.each([
    ['empty text', '', ''],
    ['only spaces', '   ', '\n\n\t'],
    ['symbols', '§§§ ### ***', '<<<>>> &&& ;;; ... ---'],
    ['characters from other scripts', 'Инженер 工程师', 'Это объявление 这是广告 مرحبا'],
    ['control characters', '\u0000\u0007', '\u001b[31m\u0000'],
  ])('%s gives nothing', (_name, title, description) => {
    expect(extract(title, description)).toEqual({ ...UNKNOWN_FACTS });
  });
});

describe('ambiguous wording', () => {
  test.each([
    ['two levels in the title', 'Junior/Senior Developer'],
    ['no level in the title', 'Developer'],
  ])('%s gives UNKNOWN seniority', (_name, title) => {
    expect(extract(title).seniority).toBe('UNKNOWN');
  });

  test('a level mentioned only in the text is not used', () => {
    expect(extract('Developer', 'Vais trabalhar com engenheiros seniores e com um tech lead.').seniority).toBe('UNKNOWN');
  });

  test.each([
    ['Engineer I', 'ENGINEER_I'],
    ['Engineer III', 'ENGINEER_III'],
    ['Level 1 Support', 'LEVEL_1'],
    ['L2 Support Engineer', 'LEVEL_2'],
    ['L3 Systems Engineer', 'LEVEL_3'],
    ['Associate Engineer', 'ASSOCIATE'],
    ['Graduate Systems Engineer', 'GRADUATE'],
    ['Staff Engineer', 'STAFF'],
    ['Principal Engineer', 'PRINCIPAL'],
    ['IT Manager', 'MANAGER'],
    ['IT Director', 'DIRECTOR'],
  ])('classifies title level %s without inferring it from colleagues', (title, expected) => {
    expect(extract(title).seniority).toBe(expected);
    expect(extract('Systems Engineer', `${title} colleagues will help you.`).seniority).toBe('UNKNOWN');
  });

  test('different amounts of experience give no amount', () => {
    const text = '3 anos de experiência em Linux.\n1 ano de experiência com Ansible.';
    expect(extract('Sysadmin', text).experienceYears).toBeNull();
  });

  test('the same amount said twice is kept', () => {
    expect(extract('Sysadmin', 'Mínimo de 2 anos de experiência.\nExperiência de 2 anos em suporte.').experienceYears).toEqual({ min: 2, max: null });
  });

  test.each([
    ['1 a 3 anos de experiência', { min: 1, max: 3 }],
    ['2-4 years of experience', { min: 2, max: 4 }],
    ['experiência até 2 anos', { min: 0, max: 2 }],
    ['dois anos de experiência', { min: 2, max: null }],
    ['+3 anos de experiência', { min: 3, max: null }],
    ['Não é necessária experiência', { min: 0, max: null }],
    ['No prior experience required', { min: 0, max: null }],
    ['40 anos de experiência', null],
    ['Uma empresa com mais de 20 anos de experiência no mercado', null],
    ['Contrato de 2 anos', null],
  ])('%j gives %j years', (text, years) => {
    expect(extract('Técnico', text).experienceYears).toEqual(years);
  });

  test('contradicting words in one sentence give MENTIONED', () => {
    const facts = extract('Técnico', 'Linux obrigatório e Windows valorizado.');
    expect(facts.technologies).toEqual([
      { code: 'LINUX', requirement: 'MENTIONED' },
      { code: 'WINDOWS', requirement: 'MENTIONED' },
    ]);
  });

  test('the strongest of several mentions is kept', () => {
    const facts = extract('Técnico', 'Valorizamos:\n- Linux\nRequisitos:\n- Linux');
    expect(facts.technologies).toEqual([{ code: 'LINUX', requirement: 'REQUIRED' }]);
  });

  test('different levels of one language give UNKNOWN', () => {
    const facts = extract('Técnico', 'Inglês fluente.\nNível de inglês básico.');
    expect(facts.languages).toEqual([{ code: 'ENGLISH', level: 'UNKNOWN', requirement: 'MENTIONED' }]);
  });

  test('a language with no level keeps the level of another mention', () => {
    const facts = extract('Técnico', 'Inglês fluente.\nComunicar em inglês com clientes.');
    expect(facts.languages).toEqual([{ code: 'ENGLISH', level: 'ADVANCED', requirement: 'MENTIONED' }]);
  });

  test('levels go with the nearest language', () => {
    const facts = extract('Técnico', 'Inglês fluente e francês intermédio.');
    expect(facts.languages).toEqual([
      { code: 'ENGLISH', level: 'ADVANCED', requirement: 'MENTIONED' },
      { code: 'FRENCH', level: 'INTERMEDIATE', requirement: 'MENTIONED' },
    ]);
  });
});

describe('negation', () => {
  test('removes what is said not to be needed', () => {
    const facts = extract('Técnico', 'Não é necessário conhecimento de Windows.\nWithout on-call duties.');
    expect(facts.technologies).toEqual([]);
    expect(facts.workRequirements).toEqual([]);
  });

  test('reaches only the end of its clause', () => {
    const facts = extract('Técnico', 'Não é necessária experiência, mas conhecimentos de Linux são valorizados.');
    expect(facts.technologies).toEqual([{ code: 'LINUX', requirement: 'PREFERRED' }]);
    expect(facts.experienceYears).toEqual({ min: 0, max: null });
  });

  test('"não é obrigatório" is not a requirement, even under the requirements', () => {
    const facts = extract('Técnico', 'Requisitos:\n- Python, que não é obrigatório');
    expect(facts.technologies).toEqual([{ code: 'PYTHON', requirement: 'MENTIONED' }]);
  });

  test.each(['Contrato sem termo e trabalho com Linux.', 'Não só Linux, também Windows.'])('is not seen in %j', (text) => {
    expect(extract('Técnico', text).technologies.map(({ code }) => code)).toContain('LINUX');
  });
});

describe('words with another meaning', () => {
  test.each([
    ['remote support is not remote work', 'Suporte remoto aos utilizadores e remote access.', 'workModelsInText', []],
    ['a Portuguese company is not the Portuguese language', 'Somos uma empresa portuguesa.', 'languages', []],
    ['Scrum Master is not a degree', 'Trabalharás com o Scrum Master.', 'education', []],
    ['Apache Kafka is not the Apache server', 'Experiência com Apache Kafka.', 'technologies', []],
    ['social networks are not computer networks', 'Gestão de redes sociais.', 'responsibilities', []],
    ['travel insurance is not travel', 'Seguro de viagem incluído.', 'workRequirements', []],
    ['benefits are not requirements', 'Oferecemos:\n- Formação em AWS\n- Certificação CCNA paga', 'technologies', []],
  ])('%s', (_name, text, field, expected) => {
    expect(extract('Técnico', text)[field as keyof typeof UNKNOWN_FACTS]).toEqual(expected);
  });
});

describe('malformed input', () => {
  test('HTML that was not converted gives only fixed values', () => {
    const facts = extract('<b>Técnico</b>', '<ul><li>Linux<script>alert(1)</script></li></ul>&nbsp;&lt;p&gt;');
    expect(facts.technologies).toEqual([{ code: 'LINUX', requirement: 'MENTIONED' }]);
  });

  test('a very long text is read in bounded time', () => {
    const huge = `Linux. ${'a'.repeat(MAX_TEXT_LENGTH * 20)} Python.`;
    const before = performance.now();
    const facts = extract('x'.repeat(100_000), huge);
    expect(performance.now() - before).toBeLessThan(2_000);
    expect(facts.technologies).toEqual([{ code: 'LINUX', requirement: 'MENTIONED' }]);
  });

  test('text built to slow down patterns is read in bounded time', () => {
    const before = performance.now();
    extract('Técnico', `${'1 a 1 a '.repeat(5_000)}anos de experiência ${'nao '.repeat(5_000)}`);
    expect(performance.now() - before).toBeLessThan(2_000);
  });
});

test('completeness depends only on the length of the text', () => {
  expect([completenessOf(''), completenessOf('a'.repeat(299)), completenessOf('a'.repeat(300))]).toEqual(['incomplete', 'incomplete', 'complete']);
});

describe('whatever the text, the result has only fixed values', () => {
  const allowed = new Set<unknown>(
    Object.values(taxonomy).flatMap((value) => (Array.isArray(value) ? value : [])),
  );
  const names = ['Ondina Vasconcelos', 'Brízida Quaresma', 'Teodolinda Marçal', 'Linux Torvaldo Pires'];
  const words = ['Linux', 'inglês', 'fluente', 'Requisitos:', 'não', 'sem', '2 anos', 'experiência', 'híbrido', 'Junior', 'CCNA', ',', '\n', '-', 'C#', '.NET'];

  // A fixed seed: the same texts on every run.
  let seed = 7;
  const random = (limit: number) => ((seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31), seed % limit);
  const pick = <T>(values: readonly T[]) => values[random(values.length)]!;

  test.each(Array.from({ length: 200 }, (_, index) => index))('random text %i', () => {
    const parts = Array.from({ length: 60 }, () => (random(3) === 0 ? pick(names) : pick(words)));
    const facts = extract(parts.slice(0, 8).join(' '), parts.join(' '));
    expect(jobFactsSchema.safeParse(facts).success).toBe(true);
    const strings: unknown[] = [];
    JSON.stringify(facts, (_key, value) => (typeof value === 'string' && strings.push(value), value));
    expect(strings.filter((value) => !allowed.has(value))).toEqual([]);
  });
});
