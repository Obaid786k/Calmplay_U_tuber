import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import Dialog from '@/components/ui/Dialog';
import { useUi } from '@/features/ui/UiProvider';
import { playlistRepo } from '@/features/playlists/playlistRepo';
import { usePlaylistActions } from '@/features/playlists/usePlaylists';
import { CheckIcon, PlusIcon, PlaylistIcon } from '@/components/icons';
import { formatTotal } from '@/lib/format';

/**
 * "Save to playlist", like YouTube's: every playlist with a tick when the video is in it — a
 * click adds it or takes it out straight away — and "New playlist" at the bottom. Works for one
 * video (the Save button under the player, Shift + S) or many (a selection, the whole queue).
 * Rendered once in App; opened with useUi().openSave(videos).
 */
export default function SaveToPlaylistDialog() {
  const { saveVideos, closeSave } = useUi();
  const open = !!saveVideos;
  // While it slides away (phones), it still shows what it was showing.
  const last = useRef([]);
  if (saveVideos) last.current = saveVideos;
  const videos = saveVideos ?? last.current;
  const many = videos.length > 1;
  const title = many ? `Save ${videos.length} videos to…` : 'Save to…';
  return (
    <Dialog open={open} onClose={closeSave} title={title} labelledBy="save-dialog-title" footer={<button type="button" className="btn btn-ghost" onClick={closeSave}>Done</button>}>
      {videos.length ? <SaveBody videos={videos} /> : null}
    </Dialog>
  );
}

function SaveBody({ videos }) {
  const { create, addTo, removeFrom } = usePlaylistActions();
  const { closeSave } = useUi();
  const ids = videos.map((v) => v.id);
  const key = ids.join(',');
  const lists = useLiveQuery(async () => {
    const [summaries, counts] = await Promise.all([playlistRepo.summaries(), playlistRepo.containing(ids)]);
    return summaries.map((p) => ({ ...p, has: counts.get(p.id) ?? 0 }));
  }, [key], null);
  const [naming, setNaming] = useState(false);

  // No playlists yet: go straight to naming the first one.
  useEffect(() => { if (lists && lists.length === 0) setNaming(true); }, [lists]);

  async function flip(p) {
    // Read it now, not from the last render: two quick clicks must add, then remove.
    const has = (await playlistRepo.containing(ids)).get(p.id) ?? 0;
    if (has >= ids.length) await removeFrom(p.id, ids, p.name);
    else await addTo(p.id, videos, p.name);
  }

  return (
    <div className="-mx-2 flex flex-col gap-1">
      {videos.length === 1 ? (
        <p className="m-0 mb-1 truncate px-2 text-[13px] text-ink-muted" title={videos[0].title}>{videos[0].unresolved ? 'YouTube video' : videos[0].title}</p>
      ) : null}
      {lists?.length ? (
        <ul className="m-0 flex max-h-[min(50vh,360px)] list-none flex-col gap-0.5 overflow-y-auto p-0" aria-label="Your playlists">
          {lists.map((p) => {
            const all = p.has >= ids.length;
            const some = p.has > 0 && !all;
            return (
              <li key={p.id}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={all ? true : some ? 'mixed' : false}
                  onClick={() => flip(p)}
                  className="row flex w-full items-center gap-3 rounded-xl border-0 bg-transparent px-2 py-2 text-left"
                >
                  <span className="sel-box" aria-hidden="true" data-checked={all || some || undefined}>{all ? <CheckIcon size={13} strokeWidth={3} /> : some ? <span className="h-0.5 w-2 rounded bg-current" /> : null}</span>
                  <PlaylistThumb thumbs={p.thumbs} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-ink">{p.name}</span>
                    <span className="block text-xs text-ink-muted">{p.count} video{p.count === 1 ? '' : 's'}{p.totalSec ? ` · ${formatTotal(p.totalSec)}` : ''}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {naming ? (
        <NewPlaylistForm
          onCancel={lists?.length ? () => setNaming(false) : null}
          onCreate={async (name) => { await create(name, videos); closeSave(); }}
        />
      ) : (
        <button type="button" className="row mt-1 flex w-full items-center gap-3 rounded-xl border-0 bg-transparent px-2 py-2.5 text-left text-sm font-semibold text-primary-soft-ink" onClick={() => setNaming(true)}>
          <span className="flex h-6 w-6 items-center justify-center"><PlusIcon size={18} strokeWidth={2} /></span>
          New playlist
        </button>
      )}
    </div>
  );
}

/** The small "name it" form (also used on the Library's Playlists tab). */
export function NewPlaylistForm({ onCreate, onCancel, suggested = '', submitLabel = 'Create' }) {
  const [name, setName] = useState(suggested);
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);
  return (
    <form
      className="mt-1 flex flex-col gap-2 rounded-xl border border-line bg-surface p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!name.trim() || busy) return;
        setBusy(true);
        await onCreate(name);
        setBusy(false);
        setName('');
      }}
    >
      <label htmlFor="new-playlist-name" className="text-xs font-semibold text-ink-muted">New playlist</label>
      <input
        ref={ref}
        id="new-playlist-name"
        value={name}
        maxLength={80}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape' && onCancel) { e.preventDefault(); e.stopPropagation(); onCancel(); } }}
        placeholder="Name your playlist"
        className="text-input"
        autoComplete="off"
      />
      <div className="flex justify-end gap-2">
        {onCancel ? <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button> : null}
        <button type="submit" className="btn btn-primary" disabled={!name.trim() || busy}>{submitLabel}</button>
      </div>
    </form>
  );
}

/** A small 16:9 cover: the first video's thumbnail, or a calm placeholder. */
export function PlaylistThumb({ thumbs, size = 64 }) {
  const first = thumbs?.[0]?.url;
  return (
    <span className="relative flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-surface-raised text-ink-muted" style={{ width: size, height: Math.round((size * 9) / 16) }}>
      {first ? <img src={first} alt="" className="h-full w-full object-cover" loading="lazy" /> : <PlaylistIcon size={18} />}
    </span>
  );
}
