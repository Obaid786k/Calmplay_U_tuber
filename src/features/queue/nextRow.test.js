import { describe, it, expect } from 'vitest';
import { nextRow } from '@/features/queue/nextRow';

const rows = [1, 2, 3].map((n) => ({ id: n, position: n * 10 }));

describe('nextRow', () => {
  it('is the row after the one playing, wrapping round to the top', () => {
    expect(nextRow(rows, rows[0]).id).toBe(2);
    expect(nextRow(rows, rows[2]).id).toBe(1);
  });
  it('is the top row when nothing from the queue is playing', () => {
    expect(nextRow(rows, null).id).toBe(1);
  });
  it('carries on from the place of a row that was taken out while it played', () => {
    expect(nextRow([rows[0], rows[2]], rows[1]).id).toBe(3);
  });
  it('is nothing when only the playing row is left, or the queue is empty', () => {
    expect(nextRow([rows[0]], rows[0])).toBe(null);
    expect(nextRow([], null)).toBe(null);
  });
});
