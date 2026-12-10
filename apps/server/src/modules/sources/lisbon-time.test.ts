import { expect, test } from 'vitest';
import { parseLisbonTime } from './lisbon-time.ts';

test.each([
  ['2026-12-10 07:00:00', '2026-12-10T07:00:00.000Z'],
  ['2026-07-06 13:37:20', '2026-07-06T12:37:20.000Z'],
  ['2026-07-06 00:30:00', '2026-07-05T23:30:00.000Z'],
  ['2026-03-29 00:59:59', '2026-03-29T00:59:59.000Z'],
  ['2026-03-29 02:00:00', '2026-03-29T01:00:00.000Z'],
  ['2026-10-25 02:00:00', '2026-10-25T02:00:00.000Z'],
])('%s in Lisbon is %s', (value, expected) => {
  expect(parseLisbonTime(value)?.toISOString()).toBe(expected);
});

test.each(['', '0000-00-00 00:00:00', '2026-02-30 10:00:00', '2026-12-10', '10/12/2026 07:00:00', '2026-12-10T07:00:00Z'])(
  '%j is not a Lisbon time',
  (value) => {
    expect(parseLisbonTime(value)).toBeNull();
  },
);
