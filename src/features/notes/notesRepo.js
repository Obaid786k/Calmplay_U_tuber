import { db } from '@/lib/db';
import { detailsOf } from '@/lib/freshness';
import { formatDuration } from '@/lib/format';
import { MAX_NOTE_CHARS, MAX_NOTE_TOPIC_CHARS } from '@/config/app';

/**
 * Your notes on videos. A note is a moment in a video (`at`, in seconds) with an optional topic
 * and your text, plus the video's title / channel so the Library can list it. Those YouTube
 * details are refreshed like the history's (lib/freshness.js); your words never expire.
 *
 * @typedef {{ id:number, videoId:string, at:number, topic:string, text:string, createdAt:number,
 *   updatedAt:number, title:string, channelId:string, channelTitle:string, thumbnailUrl:string }} Note
 */

const clean = (s, max) => String(s ?? '').replace(/\r\n?/g, '\n').trim().slice(0, max);
const cleanTopic = (s) => clean(s, MAX_NOTE_TOPIC_CHARS).replace(/\s+/g, ' ');
const cleanAt = (at) => (Number.isFinite(at) && at > 0 ? Math.floor(at) : 0);
const hasRealDetails = (v) => !v.unresolved && v.title && v.title !== 'YouTube video';

export const notesRepo = {
  /** @returns {Promise<number>} the new note's id */
  async add(video, { at = 0, topic = '', text = '' }, now = Date.now()) {
    const body = clean(text, MAX_NOTE_CHARS);
    if (!video?.id || !body) throw new Error('A note needs some text.');
    return db.notes.add({
      videoId: video.id,
      ...detailsOf(video),
      at: cleanAt(at),
      topic: cleanTopic(topic),
      text: body,
      createdAt: now,
      updatedAt: now,
      detailsAt: hasRealDetails(video) ? now : 0,
    });
  },

  async update(id, { at, topic, text }, now = Date.now()) {
    const patch = { updatedAt: now };
    if (at !== undefined) patch.at = cleanAt(at);
    if (topic !== undefined) patch.topic = cleanTopic(topic);
    if (text !== undefined) {
      patch.text = clean(text, MAX_NOTE_CHARS);
      if (!patch.text) throw new Error('A note needs some text.');
    }
    await db.notes.update(id, patch);
  },

  /** @returns {Promise<Note|undefined>} the removed note, for Undo */
  async remove(id) {
    const row = await db.notes.get(id);
    if (row) await db.notes.delete(id);
    return row;
  },

  restore: (row) => db.notes.put(row),

  /** One video's notes, in the order they happen in the video. */
  forVideo: (videoId) => db.notes.where('videoId').equals(videoId).sortBy('at'),

  /** Every note, newest first. */
  all: () => db.notes.orderBy('updatedAt').reverse().toArray(),
};

/** Topics you used, most recent first, without repeats (for the topic suggestions). */
export function recentTopics(notes, max = 12) {
  const seen = new Map();
  for (const n of [...notes].sort((a, b) => b.updatedAt - a.updatedAt)) {
    const t = n.topic?.trim();
    if (t && !seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t);
    if (seen.size >= max) break;
  }
  return [...seen.values()];
}

/** Notes grouped by video: the video with the newest note first, each video's notes in time order. */
export function groupByVideo(notes) {
  const groups = new Map();
  for (const n of notes) {
    const g = groups.get(n.videoId) ?? { videoId: n.videoId, notes: [], latest: 0, video: null };
    g.notes.push(n);
    if (n.updatedAt >= g.latest) {
      g.latest = n.updatedAt;
      g.video = noteToVideo(n);
    }
    groups.set(n.videoId, g);
  }
  for (const g of groups.values()) g.notes.sort((a, b) => a.at - b.at || a.createdAt - b.createdAt);
  return [...groups.values()].sort((a, b) => b.latest - a.latest);
}

/** The video a note belongs to, in the shape the player takes. */
export function noteToVideo(n) {
  return {
    id: n.videoId,
    title: n.title || 'YouTube video',
    channelId: n.channelId ?? '',
    channelTitle: n.channelTitle ?? '',
    thumbnailUrl: n.thumbnailUrl,
    durationSec: n.durationSec ?? 0,
    liveStatus: n.liveStatus ?? 'none',
    embeddable: n.embeddable !== false,
    unresolved: !!n.unresolved,
  };
}

export const stamp = (at) => formatDuration(at) || '0:00';

/** All notes as Markdown: one heading per video, a line per note with a link to its moment. */
export function notesToMarkdown(notes, now = Date.now()) {
  const lines = [`# Calmplay notes`, '', `Exported ${new Date(now).toLocaleString()}`, ''];
  for (const g of groupByVideo(notes)) {
    const v = g.video;
    lines.push(`## ${v.title}`);
    if (v.channelTitle) lines.push(`*${v.channelTitle}*`);
    lines.push('');
    for (const n of g.notes) {
      const link = `https://www.youtube.com/watch?v=${n.videoId}&t=${n.at}s`;
      const topic = n.topic ? ` **${n.topic}** —` : '';
      const [first, ...rest] = n.text.split('\n');
      lines.push(`- [${stamp(n.at)}](${link})${topic} ${first}`);
      for (const r of rest) lines.push(`  ${r}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

/** Save all notes as a .md file (the browser's normal download). */
export async function downloadNotes() {
  const notes = await notesRepo.all();
  const blob = new Blob([notesToMarkdown(notes)], { type: 'text/markdown' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  a.href = url;
  a.download = `calmplay-notes-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.md`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return notes.length;
}
