import { ROLES, TECHNOLOGIES } from './taxonomy.ts';
import { z } from 'zod';

const line = z.string().trim().min(1).max(900);
const tags = z.array(z.union([z.enum(ROLES), z.enum(TECHNOLOGIES)])).max(40);
const project = z.strictObject({
  name: line,
  stack: line,
  bullets: z.array(line).min(1).max(4),
  tags,
});
export const profileSchema = z.strictObject({
  name: line,
  location: line,
  email: z.email(),
  github: z.string().regex(/^[\w-]+$/),
  linkedin: z.string().regex(/^[\w-]+$/),
  education: line,
  languages: line,
  headlines: z
    .array(
      z.strictObject({
        title: line,
        summary: line,
        tags,
        target: z
          .string()
          .regex(/^[A-Za-z-]+:[a-z0-9]+$/)
          .optional(),
      }),
    )
    .min(1)
    .refine((rows) => rows.some((h) => !h.target)),
  skills: z
    .array(z.strictObject({ group: line, text: line, tags }))
    .min(1)
    .max(5),
  projects: z.array(project).min(1).max(30),
  freelance: line,
});
export type Profile = z.infer<typeof profileSchema>;
