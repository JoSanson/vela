import { describe, expect, it } from 'vitest';
import { relativeTime } from './time';

const now = 1_800_000_000_000;
const ago = (seconds: number): number => now - seconds * 1000;

describe('relativeTime', () => {
  it('picks the largest unit that fits', () => {
    expect(relativeTime(ago(20), now)).toEqual({ value: -20, unit: 'second' });
    expect(relativeTime(ago(8 * 60), now)).toEqual({ value: -8, unit: 'minute' });
    expect(relativeTime(ago(3 * 3600), now)).toEqual({ value: -3, unit: 'hour' });
    expect(relativeTime(ago(2 * 86_400), now)).toEqual({ value: -2, unit: 'day' });
    expect(relativeTime(ago(14 * 86_400), now)).toEqual({ value: -2, unit: 'week' });
    expect(relativeTime(ago(90 * 86_400), now)).toEqual({ value: -3, unit: 'month' });
    expect(relativeTime(ago(800 * 86_400), now)).toEqual({ value: -2, unit: 'year' });
  });

  it('never reports negative zero for "just now" and handles the future', () => {
    expect(Object.is(relativeTime(now, now).value, 0)).toBe(true);
    expect(relativeTime(now + 5 * 60_000, now)).toEqual({ value: 5, unit: 'minute' });
  });
});
