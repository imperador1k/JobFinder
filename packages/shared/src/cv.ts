import { z } from 'zod';

/** Fixed by the application. AI output can never change the template, CSS or fonts. */
export const CV_TEMPLATE_VERSION = 2 as const;
export const CV_MODES = ['local', 'groq_selection', 'groq_assisted'] as const;
export type CvMode = (typeof CV_MODES)[number];
export const CV_MODE_LABELS: Record<CvMode, string> = {
  local: 'Local (sem IA)',
  groq_selection: 'Groq: seleção de projetos (dados mínimos)',
  groq_assisted: 'Groq: redação assistida (factos aprovados)',
};

const itemId = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{1,70}$/, 'Identificador inválido.');
const text = (max: number) => z.string().trim().min(1).max(max);
const httpsUrl = z
  .string()
  .trim()
  .max(400)
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password;
    } catch {
      return false;
    }
  }, 'Usa um endereço HTTPS completo.');

export const cvSkillGroupSchema = z.strictObject({
  id: itemId,
  label: text(60),
  text: text(600),
});

export const cvEntrySchema = z.strictObject({
  id: itemId,
  source: z.enum(['project', 'experience']),
  category: text(100),
  title: text(160),
  organization: text(120).optional(),
  period: text(80).optional(),
  stack: z.string().trim().max(500),
  bullets: z.array(text(500)).max(6),
  link: httpsUrl.optional(),
});

export const cvEducationSchema = z.strictObject({
  id: itemId,
  degree: text(160),
  institution: text(120).optional(),
  dates: text(120).optional(),
  notes: text(400).optional(),
});

export const cvLanguageSchema = z.strictObject({
  id: itemId,
  name: text(80),
  level: text(160).optional(),
});

/** Editable, per-vacancy CV content. It never changes the saved candidate profile. */
export const cvContentSchema = z.strictObject({
  headline: z.string().trim().max(160),
  summary: z.string().trim().max(900),
  skills: z.array(cvSkillGroupSchema).max(8),
  entries: z.array(cvEntrySchema).max(8),
  education: z.array(cvEducationSchema).max(6),
  languages: z.array(cvLanguageSchema).max(8),
});

export const cvExplanationSchema = z.strictObject({
  method: z.enum(CV_MODES),
  model: z.string().trim().min(1).max(100).optional(),
  summary: text(2400),
  selectedProjects: z.array(text(160)).max(20),
  selectedExperience: z.array(text(160)).max(20),
  gaps: z.array(text(300)).max(24),
  adjustments: z.array(text(300)).max(30),
  notes: z.array(text(300)).max(20),
});

export type CvSkillGroup = z.infer<typeof cvSkillGroupSchema>;
export type CvEntry = z.infer<typeof cvEntrySchema>;
export type CvEducation = z.infer<typeof cvEducationSchema>;
export type CvLanguage = z.infer<typeof cvLanguageSchema>;
export type CvContent = z.infer<typeof cvContentSchema>;
export type CvExplanation = z.infer<typeof cvExplanationSchema>;

export type CvVersionView = {
  id: number;
  created: number;
  photo: boolean;
  status: 'draft' | 'approved';
  method: CvMode;
  model?: string | null;
  templateVersion: number;
};

export type CvPreview = {
  content: CvContent;
  explanation: CvExplanation;
  status: 'draft';
  method: CvMode;
  model?: string;
  pdfBase64: string;
  profileHash: string;
  photo: boolean;
};
