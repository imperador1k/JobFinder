import { describe, expect, test } from 'vitest';
import { findTerms, simplify, type Term, TEXT_TERMS, TITLE_TERMS } from './extract-facts.ts';
import * as taxonomy from './taxonomy.ts';
import { SECTION_WORDS } from './vocabulary.ts';

const lists = (Object.entries(taxonomy) as [string, unknown][]).filter((entry): entry is [string, readonly string[]] => Array.isArray(entry[1]));

describe('taxonomies', () => {
  test.each(lists)('%s has unique codes in one format', (_name, codes) => {
    expect(new Set(codes).size).toBe(codes.length);
    for (const code of codes) expect(code).toMatch(/^(?:[A-Z][A-Z0-9_]*|[a-z][a-z_]*)$/);
  });

  test('every value that text can produce has words, and no word points to an unknown value', () => {
    const covered = (category: Term['category'], terms: Term[]) => new Set(terms.filter((term) => term.category === category).map(({ code }) => code));
    const pairs: [Term['category'], Term[], readonly string[]][] = [
      ['role', TITLE_TERMS, taxonomy.ROLES],
      ['seniority', TITLE_TERMS, taxonomy.SENIORITIES.filter((code) => code !== 'UNKNOWN')],
      ['technology', TEXT_TERMS, taxonomy.TECHNOLOGIES],
      ['certification', TEXT_TERMS, taxonomy.CERTIFICATIONS],
      ['education', TEXT_TERMS, taxonomy.EDUCATION_LEVELS],
      ['language', TEXT_TERMS, taxonomy.LANGUAGES],
      ['languageLevel', TEXT_TERMS, taxonomy.LANGUAGE_LEVELS.filter((code) => code !== 'UNKNOWN')],
      ['responsibility', TEXT_TERMS, taxonomy.RESPONSIBILITIES],
      ['workRequirement', TEXT_TERMS, taxonomy.WORK_REQUIREMENTS],
      ['workModel', TEXT_TERMS, taxonomy.WORK_MODELS_IN_TEXT],
    ];
    for (const [category, terms, codes] of pairs) expect([...covered(category, terms)].sort()).toEqual([...codes].sort());
  });
});

describe.each([
  ['title', TITLE_TERMS],
  ['text', TEXT_TERMS],
])('words for the %s', (_name, terms) => {
  test('each phrase has one meaning', () => {
    const phrases = terms.map(({ phrase }) => phrase);
    expect(phrases.filter((phrase, index) => phrases.indexOf(phrase) !== index)).toEqual([]);
  });

  test.each(terms.map((term) => [term.phrase, term] as const))('%j is written as simplified text and is found', (phrase, term) => {
    expect(simplify(phrase)).toBe(phrase);
    expect(phrase).toBe(phrase.trim());
    const found = findTerms(`x ${phrase} x`, terms);
    expect(found).toEqual([expect.objectContaining({ phrase, category: term.category, code: term.code })]);
  });
});

test('section headings are simplified text', () => {
  for (const cue of Object.values(SECTION_WORDS).flat()) expect(simplify(cue)).toBe(cue);
});

describe('finding words', () => {
  const codes = (text: string) => findTerms(simplify(text), TEXT_TERMS).map(({ code }) => code);

  test('needs whole words', () => {
    expect(codes('Javascript, Pythonic, Linuxeiro, unixtime, scripted, internal')).toEqual(['JAVASCRIPT']);
  });

  test('prefers the longest phrase', () => {
    expect(codes('Windows Server, Azure AD, Apache Kafka, suporte remoto')).toEqual(['WINDOWS_SERVER', 'ACTIVE_DIRECTORY', 'ignored', 'ignored']);
  });

  test('handles symbols', () => {
    expect(codes('C#, C++, .NET, CompTIA A+, Network+, TCP/IP, CI/CD')).toEqual([
      'CSHARP', 'CPP', 'DOTNET', 'COMPTIA_A_PLUS', 'COMPTIA_NETWORK_PLUS', 'TCP_IP', 'CI_CD',
    ]);
  });

  test('ignores accents and letter case', () => {
    expect(codes('INGLÊS, Formação de Utilizadores, Língua')).toEqual(['ENGLISH', 'USER_TRAINING', 'languageContext']);
  });
});
