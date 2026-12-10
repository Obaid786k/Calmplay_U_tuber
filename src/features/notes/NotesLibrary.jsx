import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { usePlayer } from '@/features/player/PlayerProvider';
import { useJumpTo } from '@/features/player/useJumpTo';
import { notesRepo, groupByVideo, recentTopics, stamp } from '@/features/notes/notesRepo';
import { useNoteActions } from '@/features/notes/useNoteActions';
import { NoteEditor } from '@/features/notes/NotesPanel';
import Thumbnail from '@/components/ui/Thumbnail';
import EmptyState, { RowSkeletons } from '@/components/ui/EmptyState';
import { formatAgo } from '@/lib/format';
import { NoteIcon, SearchIcon, DownloadIcon, EditIcon, DeleteIcon } from '@/components/icons';

/**
 * Library → Notes: every note, grouped by video (the video you wrote in last comes first).
 * Search finds words in notes, topics, titles and channels. A time plays that video from there.
 */
export default function NotesLibrary() {
  const notes = useLiveQuery(() => notesRepo.all(), [], null);
  const [q, setQ] = useState('');
  const { exportAll } = useNoteActions();
  const { current } = usePlayer();

  const groups = useMemo(() => {
    if (!notes) return [];
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const hit = (n) => {
      const hay = `${n.text} ${n.topic} ${n.title} ${n.channelTitle}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    };
    return groupByVideo(words.length ? notes.filter(hit) : notes);
  }, [notes, q]);
  const topics = useMemo(() => (notes ? recentTopics(notes) : []), [notes]);

  if (notes === null) return <RowSkeletons count={4} />;
  if (!notes.length) {
    return (
      <EmptyState
        icon={NoteIcon}
        title="No notes yet"
        hint="While a video plays, press Shift+N (or the Notes button under it) and write. Each note keeps its moment in the video."
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 flex-1 basis-56">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted"><SearchIcon size={16} /></span>
          <input type="search" className="text-input pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your notes" aria-label="Search notes" />
        </label>
        <button type="button" className="btn" onClick={exportAll} title="Save every note as a Markdown file (with links to each moment)">
          <DownloadIcon size={16} />Export
        </button>
      </div>

      {!groups.length ? (
        <p className="m-0 py-8 text-center text-sm text-ink-muted">No notes match “{q.trim()}”.</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0" aria-label="Notes by video">
          {groups.map((g) => <NoteGroup key={g.videoId} group={g} topics={topics} isCurrent={current?.id === g.videoId} />)}
        </ul>
      )}
    </div>
  );
}

function NoteGroup({ group, topics, isCurrent }) {
  const jump = useJumpTo();
  const { video, notes } = group;
  const title = video.unresolved ? 'YouTube video' : video.title;
  return (
    <li className="note-group">
      <div className="flex items-start gap-3">
        <Thumbnail video={{ ...video, title }} onPlay={() => jump(notes[0]?.at ?? 0, video)} label="Play from the first note" width={128} />
        <div className="min-w-0 flex-1 pt-0.5">
          <h3 className="m-0 line-clamp-2 text-sm font-bold leading-snug">{title}</h3>
          <div className="mt-0.5 truncate text-xs text-ink-muted">
            {[video.channelTitle, `${notes.length} note${notes.length === 1 ? '' : 's'}`, `last ${formatAgo(group.latest)}`].filter(Boolean).join(' · ')}
          </div>
          {isCurrent ? <span className="badge badge-playing mt-1.5">Playing</span> : null}
        </div>
      </div>
      <ol className="m-0 mt-3 flex list-none flex-col gap-1 p-0" aria-label={`Notes on ${title}`}>
        {notes.map((n) => <LibraryNote key={n.id} note={n} video={video} topics={topics} jump={jump} />)}
      </ol>
    </li>
  );
}

function LibraryNote({ note, video, topics, jump }) {
  const { remove } = useNoteActions();
  const [editing, setEditing] = useState(false);
  return (
    <li className="note-item">
      <div className="flex items-center gap-2">
        <button type="button" className="chapter-time note-time" onClick={() => jump(note.at, video)} aria-label={`Play from ${stamp(note.at)}`} title={`Play from ${stamp(note.at)}`}>
          {stamp(note.at)}
        </button>
        {note.topic ? <span className="note-topic">{note.topic}</span> : null}
        <span className="flex-1" />
        {!editing ? (
          <span className="note-tools">
            <button type="button" className="ib ib-ghost ib-sm" onClick={() => setEditing(true)} aria-label="Edit note" title="Edit"><EditIcon size={14} /></button>
            <button type="button" className="ib ib-ghost ib-sm" onClick={() => remove(note)} aria-label="Delete note" title="Delete"><DeleteIcon size={14} /></button>
          </span>
        ) : null}
      </div>
      {editing ? <NoteEditor note={note} topics={topics} onDone={() => setEditing(false)} /> : <p className="note-text">{note.text}</p>}
    </li>
  );
}
