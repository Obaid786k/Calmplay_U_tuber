import { db } from '@/lib/db';
import { APP_NAME, APP_VERSION, MAX_QUEUE, THEME_STORAGE_KEY } from '@/config/app';

/**
 * Backup & restore of everything Calmplay keeps on this device, as one JSON file.
 * Every table is included (history, queue, settings, searches, playlists, notes, watch time — and
 * any added later), so a
 * new table is backed up without touching this file. Restoring either merges into what's here
 * (nothing is lost) or replaces it.
 */

export const BACKUP_FORMAT = 'calmplay-backup';
export const BACKUP_VERSION = 1;
const MAX_FILE_BYTES = 25 * 1024 * 1024;

/** @returns {Promise<object>} the backup document */
export async function createBackup(now = Date.now()) {
  const data = {};
  await db.transaction('r', db.tables, async () => {
    for (const table of db.tables) data[table.name] = await table.toArray();
  });
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, app: APP_NAME, appVersion: APP_VERSION, exportedAt: new Date(now).toISOString(), data };
}

/** "calmplay-backup-2026-12-10.json" */
export function backupFileName(now = Date.now()) {
  const d = new Date(now);
  const pad = (n) => String(n).padStart(2, '0');
  return `${APP_NAME.toLowerCase()}-backup-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`;
}

/** Save the backup as a file (the browser's normal download). */
export async function downloadBackup() {
  const backup = await createBackup();
  const blob = new Blob([JSON.stringify(backup)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = backupFileName();
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return summarize(backup);
}

/** How many items of each kind a backup holds (for the confirm dialog and toasts). */
export function summarize(backup) {
  const d = backup?.data ?? {};
  const n = (k) => (Array.isArray(d[k]) ? d[k].length : 0);
  return { history: n('history'), queue: n('queue'), playlists: n('playlists'), notes: n('notes'), watchDays: new Set((d.watch ?? []).map((r) => r?.day)).size, settings: n('settings'), exportedAt: backup?.exportedAt ?? null };
}

/**
 * Read and check a backup file. Throws an Error with a message fit for the user.
 * @param {File} file
 */
export async function readBackupFile(file) {
  if (!file) throw new Error('No file was chosen.');
  if (file.size > MAX_FILE_BYTES) throw new Error('That file is too big to be a Calmplay backup.');
  let doc;
  try {
    doc = JSON.parse(await file.text());
  } catch {
    throw new Error("That file isn't a Calmplay backup (it isn't JSON).");
  }
  return validateBackup(doc);
}

/** @returns {object} the same document, when it's a backup this version can restore */
export function validateBackup(doc) {
  if (!doc || typeof doc !== 'object' || doc.format !== BACKUP_FORMAT || !doc.data || typeof doc.data !== 'object') {
    throw new Error("That file isn't a Calmplay backup.");
  }
  if (typeof doc.version !== 'number' || doc.version > BACKUP_VERSION) {
    throw new Error('That backup comes from a newer Calmplay. Update the app, then try again.');
  }
  return doc;
}

const isRow = (r) => r && typeof r === 'object' && !Array.isArray(r);
const rowsOf = (doc, name) => (Array.isArray(doc.data[name]) ? doc.data[name].filter(isRow) : []);

/**
 * Put a backup's data into the database.
 *  merge   — keeps everything here and adds what's missing: history keeps the latest play of
 *            each video, the queue gets the videos it doesn't have (up to its limit), settings
 *            take the backup's values, playlists are added or updated by id (their videos
 *            added without repeats), other tables add or update by key.
 *  replace — clears this device's data first, then loads the backup as it is.
 * @param {'merge'|'replace'} mode
 * @returns {Promise<{ history:number, queue:number, other:number }>} rows written
 */
export async function restoreBackup(doc, mode = 'merge') {
  validateBackup(doc);
  const tables = db.tables.filter((t) => Array.isArray(doc.data[t.name]));
  const written = { history: 0, queue: 0, other: 0 };

  await db.transaction('rw', db.tables, async () => {
    if (mode === 'replace') await Promise.all(db.tables.map((t) => t.clear()));

    for (const table of tables) {
      const rows = rowsOf(doc, table.name);
      if (!rows.length) continue;

      if (table.name === 'history') {
        const valid = rows.filter((r) => typeof r.videoId === 'string' && r.videoId);
        const have = new Map((await db.history.bulkGet(valid.map((r) => r.videoId))).filter(Boolean).map((r) => [r.videoId, r]));
        const newer = valid.filter((r) => !have.has(r.videoId) || (r.playedAt || 0) > (have.get(r.videoId).playedAt || 0));
        await db.history.bulkPut(newer);
        written.history = newer.length;
      } else if (table.name === 'queue') {
        // Row ids are local to a device: add as new rows after what's queued, no repeats.
        const current = await db.queue.orderBy('position').toArray();
        const queued = new Set(current.map((r) => r.videoId));
        let position = current.length ? current[current.length - 1].position + 1 : 0;
        const fresh = [];
        for (const r of [...rows].sort((a, b) => (a.position ?? 0) - (b.position ?? 0))) {
          if (typeof r.videoId !== 'string' || !r.videoId || queued.has(r.videoId)) continue;
          if (current.length + fresh.length >= MAX_QUEUE) break;
          queued.add(r.videoId);
          const { id: _id, upNext: _upNext, ...rest } = r;
          fresh.push({ ...rest, position: position++ });
        }
        await db.queue.bulkAdd(fresh);
        written.queue = fresh.length;
      } else if (table.name === 'playlistItems') {
        // Item ids are local to a device too: add each playlist's videos after the ones it has.
        const existing = await db.playlistItems.toArray();
        const seen = new Set(existing.map((i) => `${i.playlistId}|${i.videoId}`));
        const nextPos = new Map();
        for (const i of existing) nextPos.set(i.playlistId, Math.max(nextPos.get(i.playlistId) ?? 0, i.position + 1));
        const fresh = [];
        for (const r of [...rows].sort((a, b) => (a.position ?? 0) - (b.position ?? 0))) {
          if (typeof r.playlistId !== 'string' || typeof r.videoId !== 'string') continue;
          const k = `${r.playlistId}|${r.videoId}`;
          if (seen.has(k)) continue;
          seen.add(k);
          const position = nextPos.get(r.playlistId) ?? 0;
          nextPos.set(r.playlistId, position + 1);
          const { id: _id, ...rest } = r;
          fresh.push({ ...rest, position });
        }
        await db.playlistItems.bulkAdd(fresh);
        written.other += fresh.length;
      } else if (table.name === 'notes') {
        // Note ids are local too: add the notes this device doesn't have (same video, moment and text).
        const existing = await db.notes.toArray();
        const seen = new Set(existing.map((n) => `${n.videoId}|${n.at}|${n.text}`));
        const fresh = [];
        for (const r of rows) {
          if (typeof r.videoId !== 'string' || !r.videoId || typeof r.text !== 'string' || !r.text.trim()) continue;
          const k = `${r.videoId}|${r.at ?? 0}|${r.text}`;
          if (seen.has(k)) continue;
          seen.add(k);
          const { id: _id, ...rest } = r;
          fresh.push({ ...rest, at: Number.isFinite(r.at) ? r.at : 0 });
        }
        await db.notes.bulkAdd(fresh);
        written.other += fresh.length;
      } else if (table.name === 'watch') {
        // The same day and video on both: keep the larger count (it's the same watching, not more).
        const valid = rows.filter((r) => typeof r.key === 'string' && typeof r.videoId === 'string' && Number.isFinite(r.seconds));
        const have = new Map((await db.watch.bulkGet(valid.map((r) => r.key))).filter(Boolean).map((r) => [r.key, r]));
        const merged = valid.map((r) => {
          const h = have.get(r.key);
          return h ? { ...h, seconds: Math.max(h.seconds, r.seconds), plays: Math.max(h.plays ?? 0, r.plays ?? 0) } : r;
        });
        await db.watch.bulkPut(merged);
        written.other += merged.length;
      } else if (table.name === 'settings') {
        const valid = rows.filter((r) => typeof r.key === 'string');
        await db.settings.bulkPut(valid);
        written.other += valid.length;
      } else {
        await table.bulkPut(rows);
        written.other += rows.length;
      }
    }
  });

  // index.html reads the theme from localStorage before the first paint.
  const theme = rowsOf(doc, 'settings').find((r) => r.key === 'theme')?.value;
  if (typeof theme === 'string') {
    try { localStorage.setItem(THEME_STORAGE_KEY, theme); } catch { /* storage blocked */ }
  }
  return written;
}
