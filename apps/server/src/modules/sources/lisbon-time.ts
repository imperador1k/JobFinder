const HOUR_MS = 60 * 60 * 1000;

// Swedish dates look like 2026-12-10 07:00:00.
const lisbon = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Lisbon', dateStyle: 'short', timeStyle: 'medium' });

/** Reads a Lisbon time such as "2026-07-06 13:37:20". Returns null when it is not a real date. */
export function parseLisbonTime(value: string): Date | null {
  if (!/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value)) return null;
  const asUtc = new Date(`${value.replace(' ', 'T')}Z`);
  if (Number.isNaN(asUtc.getTime()) || asUtc.toISOString().slice(0, 19) !== value.replace(' ', 'T')) return null;

  // Lisbon is one hour ahead of UTC in summer and equal to it in winter.
  const summer = new Date(asUtc.getTime() - HOUR_MS);
  return lisbon.format(summer) === value ? summer : asUtc;
}
