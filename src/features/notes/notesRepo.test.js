import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '@/lib/db';
import { notesRepo, groupByVideo, recentTopics, notesToMarkdown } from '@/features/notes/notesRepo';
import { refreshStaleDetails } from '@/lib/freshness';
import { createBackup, restoreBackup } from '@/lib/backup';

const v = (id, title = `Video ${id}`) => ({ id: id.padEnd(11, 'x'), title, channelTitle: 'Ch', channelId: 'UC1', thumbnailUrl: '', durationSec: 600 });

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('notesRepo', () => {
  it('adds, edits and deletes notes (with undo); lists them in video order', async () => {
    const a = await notesRepo.add(v('a'), { at: 90.7, topic: '  Setup  ', text: '  install it \r\n then run  ' }, 1000);
    await notesRepo.add(v('a'), { at: 12, text: 'intro' }, 2000);
    await expect(notesRepo.add(v('a'), { at: 5, text: '   ' })).rejects.toThrow();
    let list = await notesRepo.forVideo(v('a').id);
    expect(list.map((n) => [n.at, n.topic, n.text])).toEqual([[12, '', 'intro'], [90, 'Setup', 'install it \n then run']]);
    expect(list[1]).toMatchObject({ title: 'Video a', channelTitle: 'Ch' });

    await notesRepo.update(a, { text: 'changed', topic: 'Build' }, 3000);
    expect(await db.notes.get(a)).toMatchObject({ text: 'changed', topic: 'Build', updatedAt: 3000, at: 90 });

    const removed = await notesRepo.remove(a);
    expect(await notesRepo.forVideo(v('a').id)).toHaveLength(1);
    await notesRepo.restore(removed);
    expect(await notesRepo.forVideo(v('a').id)).toHaveLength(2);
  });

  it('groups by video, suggests topics and exports Markdown with links to each moment', async () => {
    await notesRepo.add(v('a'), { at: 30, topic: 'React', text: 'hooks\nsecond line' }, 1000);
    await notesRepo.add(v('b'), { at: 5, topic: 'react', text: 'older topic spelling' }, 500);
    await notesRepo.add(v('a'), { at: 10, text: 'first' }, 1500);
    const all = await notesRepo.all();
    const groups = groupByVideo(all);
    expect(groups.map((g) => g.videoId)).toEqual([v('a').id, v('b').id]);
    expect(groups[0].notes.map((n) => n.at)).toEqual([10, 30]);
    expect(recentTopics(all)).toEqual(['React']);
    const md = notesToMarkdown(all, 0);
    expect(md).toContain('## Video a');
    expect(md).toContain(`- [0:30](https://www.youtube.com/watch?v=${v('a').id}&t=30s) **React** — hooks\n  second line`);
  });

  it("keeps YouTube details fresh, and backs up / merges notes without repeats", async () => {
    const DAY = 86_400_000;
    const old = Date.now() - 31 * DAY;
    await notesRepo.add(v('a'), { at: 1, text: 'mine' }, old);
    // Not refreshed in time: the title goes, the note stays.
    await refreshStaleDetails({ fetchVideos: async () => { throw new Error('offline'); } });
    const [n] = await notesRepo.all();
    expect(n).toMatchObject({ title: 'YouTube video', text: 'mine', unresolved: true });
    await refreshStaleDetails({ fetchVideos: async () => ({ items: [{ ...v('a', 'Fresh title') }] }) });
    expect((await notesRepo.all())[0]).toMatchObject({ title: 'Fresh title', text: 'mine' });

    const backup = await createBackup();
    await restoreBackup(backup, 'merge');
    expect(await db.notes.count()).toBe(1);
    await db.notes.clear();
    await restoreBackup(backup, 'merge');
    expect((await notesRepo.all())[0]).toMatchObject({ text: 'mine', at: 1 });
  });
});
