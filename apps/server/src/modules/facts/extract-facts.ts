// Reads a job's title and text in memory and returns only fixed values. Neither text leaves this module:
// the result is built from the word lists, never from the input, so a name in the text cannot reach it.
import { jobFactsSchema, type JobFacts, MAX_EXPERIENCE_YEARS } from './facts.ts';
import type { AdLanguage, LanguageLevel, Requirement, Seniority } from './taxonomy.ts';
import {
  CERTIFICATION_WORDS, EDUCATION_WORDS, IGNORED_PHRASES, LANGUAGE_CONTEXT_WORDS, LANGUAGE_LEVEL_WORDS, LANGUAGE_WORDS,
  NEGATION_WORDS, REQUIREMENT_WORDS, RESPONSIBILITY_WORDS, ROLE_WORDS, type Section, SECTION_WORDS, SENIORITY_WORDS,
  TECHNOLOGY_WORDS, WORK_MODEL_WORDS, WORK_REQUIREMENT_WORDS,
} from './vocabulary.ts';

/** A shorter text says too little to judge a vacancy. */
export const COMPLETE_DESCRIPTION_LENGTH = 300;
/** Longer texts are cut: real ones are far shorter, and this bounds the work. */
export const MAX_TEXT_LENGTH = 60_000;
const MAX_TITLE_LENGTH = 500;

export type Category =
  | 'role' | 'seniority' | 'technology' | 'certification' | 'education' | 'language' | 'languageLevel'
  | 'languageContext' | 'responsibility' | 'workRequirement' | 'workModel' | 'requirement' | 'negation' | 'ignored';

export interface Term {
  phrase: string;
  category: Category;
  code: string;
}

interface Match extends Term {
  start: number;
  end: number;
}

function termsOf(category: Category, words: Record<string, readonly string[]>): Term[] {
  return Object.entries(words).flatMap(([code, phrases]) => phrases.map((phrase) => ({ phrase, category, code })));
}
const single = (category: Category, phrases: readonly string[]): Term[] => phrases.map((phrase) => ({ phrase, category, code: category }));

export const TITLE_TERMS: Term[] = [...termsOf('role', ROLE_WORDS), ...termsOf('seniority', SENIORITY_WORDS)];
export const TEXT_TERMS: Term[] = [
  ...termsOf('technology', TECHNOLOGY_WORDS),
  ...termsOf('certification', CERTIFICATION_WORDS),
  ...termsOf('education', EDUCATION_WORDS),
  ...termsOf('language', LANGUAGE_WORDS),
  ...termsOf('languageLevel', LANGUAGE_LEVEL_WORDS),
  ...single('languageContext', LANGUAGE_CONTEXT_WORDS),
  ...termsOf('responsibility', RESPONSIBILITY_WORDS),
  ...termsOf('workRequirement', WORK_REQUIREMENT_WORDS),
  ...termsOf('workModel', WORK_MODEL_WORDS),
  ...termsOf('requirement', REQUIREMENT_WORDS),
  ...single('negation', NEGATION_WORDS),
  ...single('ignored', IGNORED_PHRASES),
];

/** Lower case, without accents and with simple spacing. */
export function simplify(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[ºª°]/g, 'o')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[’‘`´]/g, "'")
    .replace(/[–—‐]/g, '-')
    .replace(/[^\S\n]/g, ' ');
}

const WORD_CHARACTER = /[a-z0-9]/;

/** Every phrase of `terms` in `text`, which must be simplified. Where phrases overlap, the longest wins. */
export function findTerms(text: string, terms: Term[]): Match[] {
  const found: Match[] = [];
  for (const term of terms) {
    const prefix = term.phrase.endsWith('*');
    const phrase = prefix ? term.phrase.slice(0, -1) : term.phrase;
    for (let start = text.indexOf(phrase); start !== -1; start = text.indexOf(phrase, start + 1)) {
      const end = start + phrase.length;
      const before = text[start - 1] ?? ' ';
      const after = text[end] ?? ' ';
      const boundaryBefore = !WORD_CHARACTER.test(phrase[0]!) || !WORD_CHARACTER.test(before);
      const boundaryAfter = prefix || !/[a-z0-9+#]/.test(after) || !WORD_CHARACTER.test(phrase.at(-1)!);
      if (boundaryBefore && boundaryAfter) found.push({ ...term, start, end });
    }
  }
  found.sort((a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start);
  const kept: Match[] = [];
  for (const match of found) {
    if (kept.every((other) => match.end <= other.start || match.start >= other.end)) kept.push(match);
  }
  return kept.sort((a, b) => a.start - b.start);
}

interface Sentence {
  start: number;
  end: number;
  section: Section;
}

function sectionHeading(content: string): Section | undefined {
  let match: { section: Section; length: number } | undefined;
  for (const [section, cues] of Object.entries(SECTION_WORDS) as [Section, readonly string[]][]) {
    for (const cue of cues) {
      if (
        cue.length > (match?.length ?? 0) &&
        content.startsWith(cue) &&
        !WORD_CHARACTER.test(content[cue.length] ?? ' ')
      ) {
        match = { section, length: cue.length };
      }
    }
  }
  return match?.section;
}

/** Splits the text into sentences and notes the heading each one is under. */
function readSentences(text: string): Sentence[] {
  const sentences: Sentence[] = [];
  let section: Section = 'OTHER';
  let lineStart = 0;
  for (const line of text.split('\n')) {
    const content = line.replace(/^[\s\-•*·>]+|[\s:]+$/g, '');
    const heading = sectionHeading(content);
    if (heading !== undefined && (content.length <= 60 || /^[^.!?]{1,60}:/.test(line.trim().replace(/^[\-•*·]\s*/, '')))) {
      section = heading;
    }
    const pieces = /[^.!?;]+[.!?;]*/g;
    for (let piece = pieces.exec(line); piece !== null; piece = pieces.exec(line)) {
      sentences.push({ start: lineStart + piece.index, end: lineStart + piece.index + piece[0].length, section });
    }
    lineStart += line.length + 1;
  }
  return sentences;
}

const STRENGTH: Record<Requirement, number> = { MENTIONED: 0, PREFERRED: 1, REQUIRED: 2 };
const SECTION_REQUIREMENT: Partial<Record<Section, Requirement>> = { REQUIRED: 'REQUIRED', PREFERRED: 'PREFERRED' };

/**
 * The words of the sentence decide, and a contradiction gives MENTIONED. "Não é obrigatório" is not a
 * requirement, whatever the heading says. Without such words the heading decides.
 */
function requirementOf(affirmed: Match[], negated: Match[], section: Section): Requirement {
  const said = new Set(affirmed.filter(({ category }) => category === 'requirement').map(({ code }) => code as Requirement));
  if (said.size === 1) return [...said][0]!;
  if (said.size > 1) return 'MENTIONED';
  if (negated.some(({ category, code }) => category === 'requirement' && code === 'REQUIRED')) return 'MENTIONED';
  return SECTION_REQUIREMENT[section] ?? 'MENTIONED';
}

/** A negation reaches until the end of its clause: "sem experiência, mas com Linux" keeps Linux. */
const CLAUSE_END = /,|;| mas | but | however | porem | contudo | embora | although /g;

function negationScopes(text: string, sentence: Sentence, matches: Match[]): [number, number][] {
  return matches
    .filter(({ category }) => category === 'negation')
    .map(({ start, end }) => {
      CLAUSE_END.lastIndex = end;
      const found = CLAUSE_END.exec(text.slice(0, sentence.end));
      return [start, found === null ? sentence.end : found.index];
    });
}

const NUMBER = '(\\d{1,2}|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|one|two|three|four|five|six|seven|eight|nine|ten)';
const YEARS = '(?:anos?|years?|yrs?)';
const NUMBER_WORDS = new Map(
  ['um uma one', 'dois duas two', 'tres three', 'quatro four', 'cinco five', 'seis six', 'sete seven', 'oito eight', 'nove nine', 'dez ten']
    .flatMap((words, index) => words.split(' ').map((word) => [word, index + 1] as const)),
);
const NO_EXPERIENCE =
  /sem (?:qualquer )?(?:experiencia|experiencia profissional)|(?:nao|not) (?:e |is )?(?:necessaria|exigida|requerida|obrigatoria|required|needed|necessary) (?:qualquer )?(?:experiencia|experience)|experiencia (?:previa |profissional )?nao (?:e )?(?:necessaria|obrigatoria|exigida)|no (?:prior |previous )?experience (?:is )?(?:required|needed|necessary)|without (?:prior |previous )?experience|recent graduates? (?:are )?welcome|recem-licenciados? (?:sao )?bem-vindos?/;
const RANGE = new RegExp(`(?:entre |between )?${NUMBER} ?(?:a|e|-|to|ate|and|or|ou) ?${NUMBER} ?\\+? ?${YEARS}`, 'g');
const UP_TO = new RegExp(`(?:ate|up to|maximo de|no maximo|max\\.?) ?${NUMBER} ?${YEARS}`, 'g');
const AT_LEAST = new RegExp(`(?:(?:at least|minimum of|minimum|pelo menos|minimo de|minimo) )?(?:\\+ ?)?${NUMBER} ?\\+? ?(?:ou mais )?${YEARS}`, 'g');
/** Sentences about the company's own history, such as "20 anos de experiência no mercado". */
const ABOUT_THE_COMPANY = /\b(?:empresa|company|mercado|market|fundad|founded|historia|history|grupo|group)/;

type Years = NonNullable<JobFacts['experienceYears']>;
type ExperienceRequirement = JobFacts['experienceRequirements'][number];

function readNumber(value: string): number {
  return NUMBER_WORDS.get(value) ?? Number(value);
}

function experienceArea(sentence: string): ExperienceRequirement['area'] {
  if (/it support|technical support|help ?desk|service desk|suporte (?:tecnico|a utilizadores)|apoio ao utilizador|funcoes de suporte/.test(sentence))
    return 'IT_SUPPORT';
  if (/systems? administration|system administration|sysadmin|administracao de sistemas|administracao de servidores/.test(sentence))
    return 'SYSTEMS_ADMINISTRATION';
  if (/cloud|nuvem/.test(sentence)) return 'CLOUD';
  if (/network|networking|redes/.test(sentence)) return 'NETWORKING';
  if (/software development|software engineering|desenvolvimento de software|programacao/.test(sentence))
    return 'SOFTWARE_DEVELOPMENT';
  if (/security|cybersecurity|seguranca/.test(sentence)) return 'SECURITY';
  return 'GENERAL';
}

function experienceRequirement(sentence: string, section: Section): ExperienceRequirement['requirement'] {
  if (NO_EXPERIENCE.test(sentence)) return 'OPTIONAL';
  if (/preferred|preferably|nice to have|would be a plus|is a plus|bonus|valued|valorizad|preferencial|mais-valia|desejavel/.test(sentence))
    return 'PREFERRED';
  if (/optional|opcional|not required|not mandatory|not essential|nao (?:e )?(?:obrigatorio|obrigatoria|necessario|necessaria)/.test(sentence))
    return 'OPTIONAL';
  if (/required|mandatory|must have|at least|minimum|obrigatori|imprescindivel|necessari|exigid|minimo de|pelo menos/.test(sentence))
    return 'REQUIRED';
  if (section === 'REQUIRED') return 'REQUIRED';
  if (section === 'PREFERRED') return 'PREFERRED';
  return 'UNKNOWN';
}

function experienceIn(sentence: string, section: Section): ExperienceRequirement[] {
  if (ABOUT_THE_COMPANY.test(sentence)) return [];
  const context =
    /experienc|experiencia|similar role|similar position|relevant role|funcoes semelhantes|funcao semelhante/.test(sentence) ||
    /years?.*(?:would be a plus|is a plus|preferred)|anos?.*(?:valorizad|mais-valia|preferencial)/.test(sentence);
  const requirement = experienceRequirement(sentence, section);
  const optionalWithoutYears =
    /(?:experienc|experiencia).*(?:valued|valorizad|preferred|preferida).*(?:not required|not mandatory|nao obrigatoria|nao obrigatorio)/.test(sentence);
  if (NO_EXPERIENCE.test(sentence) || optionalWithoutYears)
    return [{ area: experienceArea(sentence), min: 0, max: null, requirement: 'OPTIONAL' }];
  if (!context) return [];

  const found: Array<Years & { start: number; end: number }> = [];
  let rest = sentence;
  for (const [pattern, read] of [
    [RANGE, (m: RegExpExecArray) => ({ min: readNumber(m[1]!), max: readNumber(m[2]!) })],
    [UP_TO, (m: RegExpExecArray) => ({ min: 0, max: readNumber(m[1]!) })],
    [AT_LEAST, (m: RegExpExecArray) => ({ min: readNumber(m[1]!), max: null })],
  ] as const) {
    const matcher = new RegExp(pattern.source, 'g');
    let match: RegExpExecArray | null;
    while ((match = matcher.exec(rest)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      found.push({ ...read(match), start, end });
      rest = rest.slice(0, start) + ' '.repeat(match[0].length) + rest.slice(end);
      matcher.lastIndex = end;
    }
  }
  return found
    .filter(({ min, max }) => min <= MAX_EXPERIENCE_YEARS && (max === null || (max >= min && max <= MAX_EXPERIENCE_YEARS)))
    .map(({ min, max, start, end }) => {
      const near = sentence.slice(Math.max(0, start - 60), Math.min(sentence.length, end + 60));
      return { area: experienceArea(near), min, max, requirement };
    });
}

const PORTUGUESE_WORDS = new Set(['de', 'que', 'para', 'com', 'em', 'os', 'as', 'uma', 'na', 'das', 'dos', 'ao', 'experiencia', 'conhecimentos', 'equipa', 'empresa']);
const ENGLISH_WORDS = new Set(['the', 'and', 'with', 'for', 'you', 'our', 'we', 'of', 'to', 'in', 'experience', 'knowledge', 'team', 'will']);

function adLanguageOf(text: string): AdLanguage {
  let portuguese = 0;
  let english = 0;
  for (const word of text.match(/[a-z]+/g) ?? []) {
    if (PORTUGUESE_WORDS.has(word)) portuguese++;
    else if (ENGLISH_WORDS.has(word)) english++;
  }
  if (portuguese + english < 10) return 'UNKNOWN';
  if (portuguese >= 2 * english) return 'PORTUGUESE';
  if (english >= 2 * portuguese) return 'ENGLISH';
  return 'UNKNOWN';
}

/** The nearest level word; two at the same distance are a contradiction. */
function levelNear(language: Match, levels: Match[]): LanguageLevel {
  const distance = (level: Match) => (level.start >= language.end ? level.start - language.end : language.start - level.end);
  const sorted = [...levels].sort((a, b) => distance(a) - distance(b));
  const [first, second] = sorted;
  if (first === undefined) return 'UNKNOWN';
  if (second !== undefined && distance(second) === distance(first) && second.code !== first.code) return 'UNKNOWN';
  return first.code as LanguageLevel;
}

const sortedCodes = <T extends string>(codes: Iterable<T>): T[] => [...new Set(codes)].sort();
const sortedMentions = <T extends string>(mentions: Map<T, Requirement>) =>
  [...mentions].sort(([a], [b]) => (a < b ? -1 : 1)).map(([code, requirement]) => ({ code, requirement }));

function remember<T extends string>(mentions: Map<T, Requirement>, code: T, requirement: Requirement): void {
  const before = mentions.get(code);
  if (before === undefined || STRENGTH[requirement] > STRENGTH[before]) mentions.set(code, requirement);
}

export interface JobText {
  title: string;
  /** Plain text. */
  description: string;
}

export function completenessOf(description: string): 'complete' | 'incomplete' {
  return description.trim().length >= COMPLETE_DESCRIPTION_LENGTH ? 'complete' : 'incomplete';
}

/** Ambiguity gives UNKNOWN or leaves a value out: a fact is only stored when the text states it. */
export function extractFacts({ title, description }: JobText): JobFacts {
  const titleText = simplify(title.slice(0, MAX_TITLE_LENGTH));
  const titleMatches = [
    ...findTerms(titleText, TITLE_TERMS.filter(({ category }) => category === 'role')),
    ...findTerms(titleText, TITLE_TERMS.filter(({ category }) => category === 'seniority')),
  ];
  const seniorities = sortedCodes(titleMatches.filter(({ category }) => category === 'seniority').map(({ code }) => code as Seniority));

  const text = simplify(description.slice(0, MAX_TEXT_LENGTH));
  const matches = findTerms(text, TEXT_TERMS);
  const technologies = new Map<string, Requirement>();
  const certifications = new Map<string, Requirement>();
  const education = new Map<string, Requirement>();
  const languages = new Map<string, { levels: Set<LanguageLevel>; requirement: Requirement }>();
  const responsibilities = new Set<string>();
  const workRequirements = new Set<string>();
  const workModels = new Set<string>();
  const experience: ExperienceRequirement[] = [];

  let next = 0;
  for (const sentence of readSentences(text)) {
    while (next < matches.length && matches[next]!.start < sentence.start) next++;
    const inSentence: Match[] = [];
    for (let index = next; index < matches.length && matches[index]!.start < sentence.end; index++) inSentence.push(matches[index]!);

    const scopes = negationScopes(text, sentence, inSentence);
    const isNegated = ({ start }: Match) => scopes.some(([from, to]) => start > from && start < to);
    const affirmed = inSentence.filter((match) => match.category !== 'negation' && !isNegated(match));
    // Work models are often listed among the benefits, so they count everywhere.
    for (const { category, code } of affirmed) if (category === 'workModel') workModels.add(code);
    if (sentence.section === 'OFFER') continue;

    experience.push(...experienceIn(text.slice(sentence.start, sentence.end), sentence.section));
    const requirement = requirementOf(affirmed, inSentence.filter(isNegated), sentence.section);
    const levels = inSentence.filter(({ category }) => category === 'languageLevel');
    const aboutLanguages = sentence.section === 'LANGUAGES' || levels.length > 0 || inSentence.some(({ category }) => category === 'languageContext');

    for (const match of affirmed) {
      const { category, code } = match;
      if (category === 'technology') remember(technologies, code, requirement);
      else if (category === 'certification') remember(certifications, code, requirement);
      else if (category === 'education') remember(education, code, requirement);
      else if (category === 'responsibility') responsibilities.add(code);
      else if (category === 'workRequirement') workRequirements.add(code);
      else if (category === 'language' && aboutLanguages) {
        const known = languages.get(code) ?? { levels: new Set(), requirement: 'MENTIONED' as Requirement };
        known.levels.add(levelNear(match, levels));
        if (STRENGTH[requirement] > STRENGTH[known.requirement]) known.requirement = requirement;
        languages.set(code, known);
      }
    }
  }

  const experienceRequirements = [...new Map(
    experience.map((value) => [
      `${value.area}:${String(value.min).padStart(2, '0')}:${value.max ?? 'x'}:${value.requirement}`,
      value,
    ]),
  ).values()].sort((a, b) => {
    const left = `${a.area}:${String(a.min).padStart(2, '0')}:${a.max ?? 'x'}:${a.requirement}`;
    const right = `${b.area}:${String(b.min).padStart(2, '0')}:${b.max ?? 'x'}:${b.requirement}`;
    return left < right ? -1 : left > right ? 1 : 0;
  });
  const experienceValues = new Set(
    experienceRequirements.map(({ min, max }) => JSON.stringify({ min, max })),
  );
  const experienceYears =
    experienceValues.size === 1 && experienceRequirements.length
      ? { min: experienceRequirements[0]!.min, max: experienceRequirements[0]!.max }
      : null;
  const facts = {
    roles: sortedCodes(titleMatches.filter(({ category }) => category === 'role').map(({ code }) => code)),
    seniority: seniorities.length === 1 ? seniorities[0]! : 'UNKNOWN',
    experienceRequirements,
    experienceYears,
    education: sortedMentions(education),
    technologies: sortedMentions(technologies),
    certifications: sortedMentions(certifications),
    languages: [...languages]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([code, { levels, requirement }]) => {
        const known = [...levels].filter((level) => level !== 'UNKNOWN');
        return { code, level: known.length === 1 ? known[0]! : 'UNKNOWN', requirement };
      }),
    responsibilities: sortedCodes(responsibilities),
    workRequirements: sortedCodes(workRequirements),
    workModelsInText: sortedCodes(workModels),
    adLanguage: adLanguageOf(`${simplify(title)} ${text}`),
  };
  // Also proves, every time, that only fixed values come out.
  return jobFactsSchema.parse(facts);
}
