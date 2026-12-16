import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Opportunity } from '@jobfinder/shared';
import { keyOf } from '../discovery/store.ts';
import { profileSchema, template } from './template.ts';

import { chooseProjects } from './groq.ts';

export class Overflow extends Error {}

export async function renderPdf(
  folder: string,
  item: Opportunity,
  withPhoto: boolean,
  report?: (used: boolean) => void,
) {
  const key = keyOf(item);
  const p = profileSchema.parse(JSON.parse(await readFile(join(folder, 'profile.json'), 'utf8')));
  const { chromium } = await import('playwright-core');
  const photo = withPhoto ? await readFile(join(folder, 'photo.jpg')) : undefined;
  const selection = report ? await chooseProjects(folder, p.projects, item.details) : undefined;
  report?.(Boolean(selection));
  const html = template(p, item.details, photo, key, selection);
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const page = await browser.newPage({ javaScriptEnabled: false, offline: true, serviceWorkers: 'block' });
    await page.route('**/*', (route) => route.abort());
    await page.setContent(html);
    await page.emulateMedia({ media: 'print' });
    const height = (await page.locator('main').boundingBox())?.height;
    if (!height || height > (297 * 96) / 25.4) {
      throw new Overflow();
    }
    return await page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true, tagged: true });
  } finally {
    await browser.close();
  }
}
