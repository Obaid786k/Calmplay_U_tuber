import { useState } from 'react';
import { PlayIcon } from '@/components/icons';
import { formatDuration } from '@/lib/format';

/** 16:9 thumbnail that doubles as a play button. Broken images become a calm block. */
export default function Thumbnail({ video, onPlay, label = 'Play now', width = 104, fluid = false }) {
  const [broken, setBroken] = useState(false);
  const height = Math.round((width * 9) / 16);
  const box = fluid ? { width: '100%', aspectRatio: '16 / 9' } : { width, height };
  const live = video.liveStatus === 'live';
  const duration = live ? null : formatDuration(video.durationSec);

  return (
    <button
      type="button"
      className="thumb relative shrink-0 overflow-hidden rounded-[9px] border-0 bg-surface-raised p-0"
      style={box}
      onClick={onPlay}
      aria-label={`${label}: ${video.title}`}
      disabled={!onPlay}
    >
      {!broken && video.thumbnailUrl ? (
        <img
          src={video.thumbnailUrl}
          alt=""
          width={width}
          height={height}
          loading="lazy"
          decoding="async"
          className="thumb-img h-full w-full object-cover"
          ref={(el) => { if (el?.complete && el.naturalWidth) el.dataset.loaded = ''; }}
          onLoad={(e) => { e.currentTarget.dataset.loaded = ''; }}
          onError={() => setBroken(true)}
        />
      ) : (
        <span className="flex h-full w-full items-center justify-center text-ink-muted"><PlayIcon size={18} /></span>
      )}
      {onPlay ? (
        <span className="po absolute inset-0 flex items-center justify-center bg-black/45 text-white">
          <PlayIcon size={22} />
        </span>
      ) : null}
      {live ? (
        <span className="badge badge-live absolute bottom-1 right-1"><span className="h-1.5 w-1.5 rounded-full bg-current" />Live</span>
      ) : duration ? (
        <span className="absolute bottom-[5px] right-[5px] rounded-[5px] bg-black/80 px-[5px] text-[11px] font-semibold text-white">{duration}</span>
      ) : null}
    </button>
  );
}
