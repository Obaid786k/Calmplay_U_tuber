import { describe, it, expect } from 'vitest';
import { formatDuration, formatCount, formatTotal, dayGroup } from '@/lib/format';

describe('format', () => {
  it('durations', () => {
    expect(formatDuration(59)).toBe('0:59');
    expect(formatDuration(61)).toBe('1:01');
    expect(formatDuration(3599)).toBe('59:59');
    expect(formatDuration(3600)).toBe('1:00:00');
    expect(formatDuration(0)).toBe('');
  });
  it('counts', () => {
    expect(formatCount(999)).toBe('999');
    expect(formatCount(1200)).toBe('1.2K');
    expect(formatCount(3_400_000)).toBe('3.4M');
    expect(formatCount(150_000)).toBe('150K');
  });
  it('totals', () => {
    expect(formatTotal(8040)).toBe('2h 14m');
    expect(formatTotal(480)).toBe('8m');
  });
  it('day groups', () => {
    const now = new Date(2026, 10, 29, 15, 0);
    expect(dayGroup(new Date(2026, 10, 29, 1).getTime(), now)).toBe('Today');
    expect(dayGroup(new Date(2026, 10, 28, 23).getTime(), now)).toBe('Yesterday');
    expect(dayGroup(new Date(2026, 10, 25).getTime(), now)).toBe('This week');
    expect(dayGroup(new Date(2026, 9, 1).getTime(), now)).toBe('Earlier');
  });
});
