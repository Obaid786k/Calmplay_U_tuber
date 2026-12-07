import { useHistory } from '@/features/history/useHistory';
import HistoryRow from '@/features/history/HistoryRow';
import { usePlayer } from '@/features/player/PlayerProvider';
import { useQueue } from '@/features/queue/useQueue';
import { useSetting } from '@/features/settings/settingsRepo';
import { useUi } from '@/features/ui/UiProvider';
import { formatAgo } from '@/lib/format';
import { RECENT_PLAYED_MAX } from '@/config/app';
import EmptyState, { RowSkeletons } from '@/components/ui/EmptyState';
import { HistoryIcon, ChevronRightIcon } from '@/components/icons';

/** Panel tab: the last few played videos, newest first. The full list is the History page. */
export default function RecentView() {
  const { rows, loading, remove } = useHistory();
  const { current, status, playNow } = usePlayer();
  const { add } = useQueue();
  const { openHistory } = useUi();
  const [enabled] = useSetting('historyEnabled');
  const recent = rows.slice(0, RECENT_PLAYED_MAX);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {!enabled ? <div className="rounded-xl border border-line bg-surface px-3 py-2 text-xs text-ink-muted">History is paused. Turn it back on in Settings.</div> : null}

      <div className="scroll-y -mx-1 min-h-0 flex-1 px-1">
        {loading ? <RowSkeletons /> : recent.length === 0 ? (
          <EmptyState icon={HistoryIcon} title="Nothing played yet" hint="Videos you play show up here." />
        ) : (
          <div className="flex flex-col gap-0.5">
            {recent.map((r) => (
              <HistoryRow
                key={r.videoId}
                row={r}
                when={formatAgo(r.playedAt)}
                isCurrent={current?.id === r.videoId}
                playing={status === 'playing'}
                onPlay={playNow}
                onAdd={(video) => add([video])}
                onRemove={remove}
              />
            ))}
          </div>
        )}
      </div>

      {rows.length ? (
        <button type="button" className="btn btn-ghost w-full" onClick={openHistory} title="History  H">
          See full history<ChevronRightIcon size={16} />
        </button>
      ) : null}
    </div>
  );
}
