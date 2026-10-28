export type RelativeUnit = 'second' | 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year';

const STEPS: [RelativeUnit, number, number][] = [
  ['second', 1, 60],
  ['minute', 60, 3_600],
  ['hour', 3_600, 86_400],
  ['day', 86_400, 604_800],
  ['week', 604_800, 2_629_800],
  ['month', 2_629_800, 31_557_600],
];

/** `at` relative to `now` in the largest fitting unit, for Intl.RelativeTimeFormat (negative = past). */
export function relativeTime(at: number, now: number): { value: number; unit: RelativeUnit } {
  const s = (at - now) / 1000;
  const abs = Math.abs(s);
  for (const [unit, size, limit] of STEPS) {
    if (abs < limit) return { value: Math.round(s / size) || 0, unit };
  }
  return { value: Math.round(s / 31_557_600), unit: 'year' };
}
