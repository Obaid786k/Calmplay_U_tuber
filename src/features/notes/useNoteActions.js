import { useCallback } from 'react';
import { notesRepo, downloadNotes } from '@/features/notes/notesRepo';
import { notify } from '@/lib/notify';

/** Delete a note (with Undo) and export them all as Markdown. */
export function useNoteActions() {
  const remove = useCallback(async (note) => {
    const row = await notesRepo.remove(note.id);
    if (row) notify.info('Note deleted', { id: 'note-removed', action: { label: 'Undo', onClick: () => notesRepo.restore(row) } });
  }, []);

  const exportAll = useCallback(async () => {
    const n = await downloadNotes();
    notify.success('Notes exported', { id: 'notes-export', detail: `${n} note${n === 1 ? '' : 's'} in a Markdown file` });
  }, []);

  return { remove, exportAll };
}
