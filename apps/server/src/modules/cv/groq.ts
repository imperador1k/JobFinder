import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { z } from 'zod';
import { ROLES, TECHNOLOGIES, type Details } from '@jobfinder/shared';
import type { Profile } from './template.ts';

const tag = z.union([z.enum(ROLES), z.enum(TECHNOLOGIES)]);
const facts = z.strictObject({
  role: z.enum(ROLES).nullable(),
  skills: z.array(z.enum(TECHNOLOGIES)).max(100),
  projects: z.array(z.array(tag).max(40)).min(2).max(30),
});
const response = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({ content: z.string().max(512) }),
      }),
    )
    .length(1),
});

// Only send controlled codes. Even a valid response cannot supply text to the PDF.
export async function chooseProjects(
  folder: string,
  projects: Profile['projects'],
  details: Pick<Details, 'role' | 'skills'>,
) {
  if (!details.role && !details.skills.length) return;
  try {
    const input = facts.parse({
      role: details.role,
      skills: details.skills,
      projects: projects.map((p) => p.tags),
    });
    const key =
      process.env.GROQ_API_KEY?.trim() ||
      parseEnv(await readFile(join(folder, '.env.groq'), 'utf8')).GROQ_API_KEY?.trim();
    if (!key) return;
    const count = Math.min(4, projects.length);
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'llama-3.1-8b-instant',
        temperature: 0,
        max_completion_tokens: 128,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content: `Rank projects by relevance to the job role and skills. Prefer complementary evidence. Return JSON {"order":[...]} with exactly ${count} distinct zero-based project indices, best first.`,
          },
          { role: 'user', content: JSON.stringify(input) },
        ],
      }),
    });
    if (!res.ok) return;
    const text = response.parse(await res.json()).choices[0]!.message.content;
    const { order } = z
      .strictObject({
        order: z
          .array(
            z
              .int()
              .min(0)
              .max(projects.length - 1),
          )
          .length(count),
      })
      .parse(JSON.parse(text));
    if (new Set(order).size !== count) return;
    return order.map((i) => projects[i]!);
  } catch {
    // Includes missing configuration, timeouts, rate limits and invalid model output.
    return;
  }
}
