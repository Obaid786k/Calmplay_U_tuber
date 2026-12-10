import { useEffect, useId, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { usePlayer } from '@/features/player/PlayerProvider';
import { usePlaybackClock } from '@/features/player/usePlaybackClock';
import { useJumpTo } from '@/features/player/useJumpTo';
import { useUi } from '@/features/ui/UiProvider';
import { notesRepo, recentTopics, stamp } from '@/features/notes/notesRepo';
import { useNoteActions } from '@/features/notes/useNoteActions';
import { db } from '@/lib/db';
import { MAX_NOTE_CHARS, MAX_NOTE_TOPIC_CHARS } from '@/config/app';
import { RowSkeletons } from '@/components/ui/EmptyState';
import { NoteIcon, CloseIcon, ClockIcon, EditIcon, DeleteIcon, LibraryIcon } from '@/components/icons';

/**
 * Notes on the playing video, on top of the side panel (Shift+N, or the Notes button). Each note
 * is pinned to a moment: the time is taken when you start writing (click it to take the
 * current time again). Notes are listed in video order — click a time to jump there. All your
 * notes are in Library → Notes.
 */
export default function NotesPanel() {
  const { current: video } = usePlayer();
  const { toggleNotes, openLibrary } = useUi();
  const notes = useLiveQuery(() => (video ? notesRepo.forVideo(video.id) : []), [video?.id], null);
  const topics = useLiveQuery(async () => recentTopics(await db.notes.orderBy('updatedAt').reverse().limit(300).toArray()), [], []);
  const clock = usePlaybackClock(!!video, 1000);
  const position = clock?.position ?? 0;
  const count = notes?.length ?? 0;

  return (
    <section aria-labelledby="notes-title" className="flex min-h-0 flex-1 flex-col gap-2.5">
      <div className="flex items-center gap-2 px-1">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary-2-soft text-primary-2-soft-ink"><NoteIcon size={17} /></span>
        <div className="min-w-0 flex-1">
          <h2 id="notes-title" className="m-0 text-[15px] font-bold">Notes</h2>
          <div className="truncate text-xs text-ink-muted">
            {!video ? 'Nothing playing' : count ? `${count} note${count === 1 ? '' : 's'} on this video` : 'On this video'}
          </div>
        </div>
        <button type="button" className="btn btn-ghost h-8 rounded-[10px] px-2.5 text-xs" onClick={() => openLibrary('notes')} title="Every note, in Library → Notes">
          <LibraryIcon size={15} />All notes
        </button>
        <button type="button" className="ib ib-ghost" style={{ '--size': '32px' }} onClick={() => toggleNotes(false)} aria-label="Close notes" title="Close notes  Shift+N">
          <CloseIcon size={15} strokeWidth={2} />
        </button>
      </div>

      {video ? <NoteComposer key={video.id} video={video} topics={topics} /> : null}

      <div className="scroll-y -mx-1 min-h-0 flex-1 px-1">
        {!video ? (
          <NotesEmpty title="Play a video to take notes" />
        ) : notes === null ? <RowSkeletons count={3} /> : !notes.length ? (
          <NotesEmpty title="No notes on this video yet" />
        ) : (
          <ol className="m-0 flex list-none flex-col gap-1.5 p-0" aria-label="Notes on this video">
            {notes.map((n, i) => {
              const next = notes[i + 1];
              const here = clock && position >= n.at && (!next || position < next.at) && position - n.at < 600;
              return <NoteItem key={n.id} note={n} here={here} topics={topics} />;
            })}
          </ol>
        )}
      </div>
    </section>
  );
}

function NotesEmpty({ title }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-8 text-center">
      <span className="text-ink-muted"><NoteIcon size={26} /></span>
      <div className="text-sm font-semibold">{title}</div>
      <div className="max-w-64 text-[13px] text-ink-muted">Write what you want to remember — each note keeps the moment, so a click takes you back to it.</div>
    </div>
  );
}

/** The "new note" box. The moment is taken when you start writing, not when you save. */
function NoteComposer({ video, topics }) {
  const { getTimes } = usePlayer();
  const clock = usePlaybackClock(true, 1000);
  const [pinned, setPinned] = useState(null);
  const [topic, setTopic] = useState('');
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const textRef = useRef(null);
  const listId = useId();
  const now = () => Math.floor(getTimes()?.position ?? clock?.position ?? 0);
  const at = pinned ?? Math.floor(clock?.position ?? 0);
  const pin = () => { if (pinned == null) setPinned(now()); };

  // Opened with the keyboard (Shift+N): straight into the text box. Not on touch screens, where
  // that would throw up the keyboard over the video.
  useEffect(() => {
    let fine = true;
    try { fine = window.matchMedia('(pointer: fine)').matches; } catch { /* old browser */ }
    if (fine) textRef.current?.focus({ preventScroll: true });
  }, []);

  async function save(e) {
    e?.preventDefault();
    if (!text.trim() || saving) return;
    setSaving(true);
    try {
      await notesRepo.add(video, { at, topic, text });
      setText('');
      setPinned(null);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="note-composer" aria-label="New note" onSubmit={save}>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="note-stamp"
          onClick={() => setPinned(now())}
          aria-label={`Note at ${stamp(at)}. Use the current time`}
          title={pinned == null ? 'The note is pinned to this moment when you start writing' : 'Use the current time instead'}
          data-pinned={pinned != null || undefined}
        >
          <ClockIcon size={13} />{stamp(at)}
        </button>
        <input
          className="note-topic-input"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          onFocus={pin}
          placeholder="Topic (optional)"
          aria-label="Topic"
          maxLength={MAX_NOTE_TOPIC_CHARS}
          list={listId}
          autoComplete="off"
        />
        <datalist id={listId}>{topics.map((t) => <option key={t} value={t} />)}</datalist>
      </div>
      <textarea
        id="note-text"
        ref={textRef}
        className="note-textarea"
        value={text}
        onChange={(e) => { pin(); setText(e.target.value); }}
        onFocus={pin}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save(e); }}
        placeholder="Write a note at this moment…"
        aria-label="Note"
        rows={3}
        maxLength={MAX_NOTE_CHARS}
      />
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11.5px] text-ink-muted">Ctrl + Enter to save</span>
        <button type="submit" className="btn btn-primary h-8 rounded-[10px] px-3 text-xs" disabled={!text.trim() || saving}>Save note</button>
      </div>
    </form>
  );
}

/** One note: its moment (jump there), topic, text; edit in place or delete (with Undo). */
function NoteItem({ note, here, topics }) {
  const jump = useJumpTo();
  const { remove } = useNoteActions();
  const [editing, setEditing] = useState(false);
  return (
    <li>
      <article className="note-item" aria-current={here ? 'true' : undefined} aria-label={`Note at ${stamp(note.at)}${note.topic ? `, ${note.topic}` : ''}`}>
        <div className="flex items-center gap-2">
          <button type="button" className="chapter-time note-time" onClick={() => jump(note.at)} aria-label={`Jump to ${stamp(note.at)}`} title={`Jump to ${stamp(note.at)}`}>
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
      </article>
    </li>
  );
}

export function NoteEditor({ note, topics = [], onDone }) {
  const [topic, setTopic] = useState(note.topic ?? '');
  const [text, setText] = useState(note.text);
  const ref = useRef(null);
  const listId = useId();
  useEffect(() => { const el = ref.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, []);
  async function save(e) {
    e?.preventDefault();
    if (!text.trim()) return;
    await notesRepo.update(note.id, { topic, text });
    onDone();
  }
  return (
    <form className="mt-2 flex flex-col gap-2" aria-label="Edit note" onSubmit={save} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onDone(); } }}>
      <input className="note-topic-input" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Topic (optional)" aria-label="Topic" maxLength={MAX_NOTE_TOPIC_CHARS} list={listId} autoComplete="off" />
      <datalist id={listId}>{topics.map((t) => <option key={t} value={t} />)}</datalist>
      <textarea
        ref={ref}
        className="note-textarea"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save(e); }}
        aria-label="Note"
        rows={3}
        maxLength={MAX_NOTE_CHARS}
      />
      <div className="flex justify-end gap-2">
        <button type="button" className="btn btn-ghost h-8 rounded-[10px] px-3 text-xs" onClick={onDone}>Cancel</button>
        <button type="submit" className="btn btn-primary h-8 rounded-[10px] px-3 text-xs" disabled={!text.trim()}>Save</button>
      </div>
    </form>
  );
}
