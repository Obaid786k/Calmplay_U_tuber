import { describe, it, expect } from 'vitest';
import { parseChapters, chapterAt, parseStamp } from '@/lib/chapters';

describe('parseChapters', () => {
  it('reads the usual formats', () => {
    const d = `Thanks for watching!

Chapters:
0:00 Intro
1:05 - Setting up the player
(12:30) Captions & quality
1. 25:00 — Q&A
Links: https://example.com`;
    expect(parseChapters(d, 1800)).toEqual([
      { index: 0, start: 0, end: 65, title: 'Intro' },
      { index: 1, start: 65, end: 750, title: 'Setting up the player' },
      { index: 2, start: 750, end: 1500, title: 'Captions & quality' },
      { index: 3, start: 1500, end: 1800, title: 'Q&A' },
    ]);
  });

  it('title first, hours, and no duration yet', () => {
    const c = parseChapters('Opening 00:00\nPart one 0:45:10\nPart two 1:02:03', 0);
    expect(c.map((x) => [x.start, x.title, x.end])).toEqual([[0, 'Opening', 2710], [2710, 'Part one', 3723], [3723, 'Part two', null]]);
  });

  it("follows YouTube's rules: from 0:00, at least 3, going up, 10 s or longer", () => {
    expect(parseChapters('1:00 A\n2:00 B\n3:00 C', 600)).toEqual([]);          // no 0:00
    expect(parseChapters('0:00 A\n2:00 B', 600)).toEqual([]);                  // only two
    expect(parseChapters('0:00 A\n0:05 B\n2:00 C', 600)).toEqual([]);          // a 5-second chapter
    expect(parseChapters('0:00 A\n1:00 B\n2:00 C\n0:30 D', 600)).toHaveLength(3); // stops where the times go down
    expect(parseChapters('0:00 A\n1:00 B\n2:00 C\n9:00 D', 300)).toHaveLength(3); // past the end
    expect(parseChapters('', 100)).toEqual([]);
    expect(parseChapters('0:00 – 1:30 a range\nnot a chapter', 100)).toEqual([]);
  });

  it('knows the chapter at a time', () => {
    const c = parseChapters('0:00 A\n1:00 B\n2:00 C', 300);
    expect(chapterAt(c, 0).title).toBe('A');
    expect(chapterAt(c, 59).title).toBe('A');
    expect(chapterAt(c, 60).title).toBe('B');
    expect(chapterAt(c, 299).title).toBe('C');
    expect(parseStamp('1:75')).toBe(null);
  });
});
