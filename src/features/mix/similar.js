/*
  "Similar videos" under the player: how much each of your videos (history, playlists) is like the
  one playing. Worked out on this device from what we know about a video — no API, no tracking:

    · words its title and channel share with this one: "Arijit Singh", "React hooks", a series'
      name. Several shared words count for much more than one, and a word that's in most of your
      videos ("song") counts for little
    · the same channel — more when it's a channel you have few videos of
    · in the same playlist of yours
    · often watched on the same days (the watch log behind Stats)

  It compares words, not meanings: "sad song" and "dard bhare geet" have nothing in common here.
*/

// Words that say nothing about what a video is about (English, Hindi, Hinglish, YouTube's own).
const EMPTY_WORDS = new Set((
  'the a an and or of to in on at for from with by is are was be it its this that you your my we he she i how what why when who '
  + 'vs feat ft prod ep episode part pt official video videos audio lyric lyrics lyrical hd hq uhd fhd 4k 8k 60fps 1080p 720p full new latest best top '
  + 'watch subscribe channel topic vevo tv '
  + 'ka ki ke ko mein me se hai hain aur par ne ye yeh wo woh ek '
  + 'का की के को में से है हैं और पर ने यह ये वो वह एक'
).split(' '));

const WORD = /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu;
const MARKS = /[\u0300-\u036f]/g; // é → e. (Not Hindi's vowel signs: those are part of the word.)
const LATIN = /^[a-z]+$/;

/** One word as it's compared: small letters, no accents, no plural s. '' = not worth comparing. */
function keyOf(word) {
  const w = word.toLowerCase();
  if (w.length < 2 || EMPTY_WORDS.has(w) || /^\d+$/.test(w)) return '';
  return w.length > 3 && w.endsWith('s') && !w.endsWith('ss') && LATIN.test(w) ? w.slice(0, -1) : w;
}

/** The words of a text → Map(key → as it's written there). */
export function wordsIn(text) {
  const out = new Map();
  const plain = String(text ?? '').normalize('NFKD').replace(MARKS, '').normalize('NFC');
  for (const w of plain.match(WORD) ?? []) {
    const key = keyOf(w);
    if (key && !out.has(key)) out.set(key, w);
  }
  return out;
}

// Splitting titles is most of the work and they rarely change: kept per video.
const kept = new Map(); // videoId → { title, channel, words, inTitle }
/** Its title's words (the first `inTitle` of them), then those only its channel's name has. */
function wordsOfRow(row) {
  const k = kept.get(row.videoId);
  if (k && k.title === row.title && k.channel === row.channelTitle) return k;
  const title = [...wordsIn(row.title).keys()];
  const entry = { title: row.title, channel: row.channelTitle, words: title, inTitle: title.length };
  const more = row.channelTitle ? [...wordsIn(row.channelTitle).keys()].filter((w) => !title.includes(w)) : [];
  if (more.length) entry.words = title.concat(more);
  kept.set(row.videoId, entry);
  return entry;
}

/**
 * How telling a shared thing is, 0.1–1: few of your videos have it → 1, most of them → next to
 * nothing (inverse document frequency, as search engines do; levelled off, so that one rare word
 * two videos happen to share never beats a singer's whole name).
 */
const rarity = (having, all) => Math.log(1 + (all - having + 0.5) / (having + 0.5));
const telling = (having, all) => Math.min(1, Math.max(0.1, rarity(having, all) / Math.min(2.5, rarity(1, all))));

// The weights: two shared words that tell something > the same channel > one such word.
const CHANNEL = 1.5;
const PLAYLIST = 1;
const TOGETHER = 1.2;

/**
 * Marks every candidate that's like the playing video: `c.like` (> 0: the higher, the more alike)
 * and `c.why` (the line on its card).
 * @param {{ id: string, title?: string, channelTitle?: string, unresolved?: boolean }} current
 * @param {{ row: object, lists?: Set<string> | null }[]} candidates
 * @param {{ lists?: Set<string>, listNames?: Map<string,string>, together?: Map<string, number> }} [more]
 *   lists: the playlists this video is in · together: videoId → days both were watched
 */
export function markSimilar(current, candidates, { lists = new Set(), listNames = new Map(), together = new Map() } = {}) {
  const known = !current.unresolved && current.title !== 'YouTube video';
  const channel = current.channelTitle?.trim() || '';
  const wanted = known ? wordsIn(`${current.title ?? ''} ${channel}`) : new Map();
  const channelWords = wordsIn(channel);
  const titleWords = wordsIn(known ? current.title : '');
  const having = new Map([...wanted.keys()].map((k) => [k, 0]));
  const inList = new Map([...lists].map((id) => [id, 0]));
  let sameChannel = 0;

  // Once over all of them: what do they share with this one, and how many share it?
  const shares = [];
  for (const c of candidates) {
    const s = { c, words: null, size: 0, channel: !!channel && c.row.channelTitle?.trim() === channel, lists: null };
    if (s.channel) sameChannel += 1;
    if (having.size) {
      const { words, inTitle } = wordsOfRow(c.row);
      s.size = words.length;
      for (let i = 0; i < words.length; i += 1) {
        const w = words[i];
        if (!having.has(w)) continue;
        having.set(w, having.get(w) + 1);
        // A channel's name counts when a title mentions it ("Arijit Singh"), never against another
        // channel's name ("Sony Music" / "Zee Music"); the same channel has its own points below.
        if (s.channel ? channelWords.has(w) : i >= inTitle && !titleWords.has(w)) continue;
        (s.words ??= []).push(w);
      }
    }
    if (inList.size && c.lists) {
      for (const id of c.lists) {
        if (!inList.has(id)) continue;
        inList.set(id, inList.get(id) + 1);
        (s.lists ??= []).push(id);
      }
    }
    if (s.words || s.channel || s.lists || together.has(c.row.videoId)) shares.push(s);
  }

  const all = candidates.length;
  for (const { c, words, size, channel: same, lists: shared } of shares) {
    let best = 0;
    let like = 0;
    const add = (points, why) => { like += points; if (points > best) { best = points; c.why = why; } };
    if (words) {
      const sum = words.reduce((n, w) => n + telling(having.get(w), all), 0);
      add((sum * (1 + 0.5 * (words.length - 1))) / (1 + size / 20), () => `Similar: ${spell(words, wanted, having)}`);
    }
    if (same) add(CHANNEL * Math.max(0.3, telling(sameChannel, all)), () => `More from ${channel}`);
    if (shared) add(PLAYLIST * Math.max(...shared.map((id) => telling(inList.get(id), all))), () => `Also in ${listNames.get(shared[0]) ?? 'the same playlist'}`);
    const days = together.get(c.row.videoId) ?? 0;
    if (days) add(Math.min(TOGETHER, 0.4 * Math.log2(1 + days)), () => 'Often watched with this');
    c.like = like;
  }
}

/** Up to three of the shared words, the most telling ones, as and in the order this title has them. */
function spell(words, wanted, having) {
  const top = new Set([...words].sort((a, b) => having.get(a) - having.get(b)).slice(0, 3));
  return [...wanted].filter(([k]) => top.has(k)).map(([, text]) => text).join(' ');
}
