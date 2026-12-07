import Thumbnail from '@/components/ui/Thumbnail';
import { cn } from '@/lib/cn';

/**
 * One row used by queue, history and search results.
 * `meta` is the second line, `badge` sits before it, `actions` on the right, `handle` on the left.
 */
export default function VideoRow({ video, onPlay, playLabel, meta, badge, actions, handle, dimmed, className, ...rest }) {
  return (
    <div className={cn('row flex items-center gap-2.5 rounded-xl px-1.5 py-[7px]', dimmed && 'opacity-60', className)} {...rest}>
      {handle}
      <Thumbnail video={video} onPlay={onPlay} label={playLabel} />
      <div className="min-w-0 flex-1">
        <div className="line-clamp-2 text-[13px] font-semibold leading-[18px]" title={video.title}>
          {video.unresolved ? <span className="skeleton inline-block h-3 w-32 align-middle" /> : video.title}
        </div>
        <div className="mt-[3px] flex min-w-0 items-center gap-1.5 text-xs text-ink-muted">
          {badge}
          <span className="truncate">{meta}</span>
        </div>
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-0.5">{actions}</div> : null}
    </div>
  );
}
