/*
  Chapters from a video description, the way YouTube makes them: lines with a timestamp
  ("0:00 Intro", "Intro - 0:00", "1. 12:30 Setup", "(1:02:15) Q&A"). YouTube only shows chapters when
  the first one starts at 0:00, there are at least three, the times go up, and each lasts at least
  10 seconds — the same rules here, so the list matches the marks on YouTube's own progress bar.
*/

const MIN_CHAPTERS = 3;
const MIN_LENGTH_SEC = 10;
const STAMP = /(?:^|[\s([{])((?:(\d{1,2}):)?(\d{1,2}):(\d{2}))(?=$|[\s)\]}.,:;|–—-])/g;

/** "1:02:15" → 3735 */
export function parseStamp(text) {
  const parts = text.split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return null;
  if (parts.length === 2) return parts[1] < 60 ? parts[0] * 60 + parts[1] : null;
  if (parts.length === 3) return parts[1] < 60 && parts[2] < 60 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : null;
  return null;
}

/** The line without its timestamp and the separators around it. */
function titleOf(line, stamp) {
  const t = line
    .replace(stamp, ' ')
    .replace(/^[\s([{]*[)\]}]?/, '')
    .replace(/^\s*(?:\d{1,3}[.)]\s+)?/, '') // "1. " / "2) " numbering
    .replace(/^[\s\-–—:|•·.,>)\]}]+/, '')
    .replace(/[\s\-–—:|•·,([{]+$/, '')
    .replace(/\(\s*\)|\[\s*\]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return t.slice(0, 120);
}

/**
 * @param {string} description
 * @param {number} [durationSec] the video's length, when known (chapters past it are dropped)
 * @returns {{ index:number, start:number, end:number|null, title:string }[]} [] when the video has none
 */
export function parseChapters(description, durationSec = 0) {
  if (!description || typeof description !== 'string') return [];
  const found = [];
  for (const raw of description.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const stamps = [...line.matchAll(STAMP)];
    if (stamps.length !== 1) continue; // "0:00 – 1:30" ranges and plain text lines are skipped
    const start = parseStamp(stamps[0][1]);
    if (start == null) continue;
    if (durationSec > 0 && start >= durationSec) continue;
    found.push({ start, title: titleOf(line, stamps[0][1]) });
  }

  // The chapter list is the run that starts at 0:00 and keeps going up.
  const first = found.findIndex((c) => c.start === 0);
  if (first < 0) return [];
  const list = [found[first]];
  for (const c of found.slice(first + 1)) {
    if (c.start <= list[list.length - 1].start) break;
    list.push(c);
  }
  if (list.length < MIN_CHAPTERS) return [];
  for (let i = 0; i < list.length; i += 1) {
    const end = i + 1 < list.length ? list[i + 1].start : (durationSec > 0 ? durationSec : null);
    if (end != null && end - list[i].start < MIN_LENGTH_SEC) return [];
  }
  return list.map((c, i) => ({
    index: i,
    start: c.start,
    end: i + 1 < list.length ? list[i + 1].start : (durationSec > 0 ? durationSec : null),
    title: c.title || `Chapter ${i + 1}`,
  }));
}

/** The chapter playing at `seconds` (the last one that has started). */
export function chapterAt(chapters, seconds) {
  if (!chapters.length || !Number.isFinite(seconds)) return null;
  let found = chapters[0];
  for (const c of chapters) {
    if (c.start <= seconds + 0.25) found = c;
    else break;
  }
  return found;
}
