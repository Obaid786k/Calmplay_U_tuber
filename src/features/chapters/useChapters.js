import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/apiClient';
import { queryKeys } from '@/lib/queryClient';
import { parseChapters, chapterAt } from '@/lib/chapters';
import { usePlayer } from '@/features/player/PlayerProvider';
import { usePlaybackClock } from '@/features/player/usePlaybackClock';

/**
 * The playing video's chapters. They come from its description: a pasted link already has it;
 * a video played from the queue, History or a playlist (we don't store descriptions) asks
 * /videos for it once — kept in memory only, like all API data.
 * @returns {{ chapters: ReturnType<typeof parseChapters>, loading: boolean }}
 */
export function useChapters() {
  const { current } = usePlayer();
  const id = current?.id;
  const known = typeof current?.description === 'string' ? current.description : null;
  const needFetch = !!id && known == null && !current?.unresolved && current?.liveStatus !== 'live';
  const query = useQuery({
    queryKey: queryKeys.videos(id ? [id] : []),
    queryFn: ({ signal }) => api.videos([id], { signal }),
    enabled: needFetch,
    staleTime: 60 * 60 * 1000,
  });
  const fetched = query.data?.items?.find((v) => v.id === id);
  const description = known ?? fetched?.description ?? '';
  const duration = current?.durationSec || fetched?.durationSec || 0;
  const chapters = useMemo(() => parseChapters(description, duration), [description, duration]);
  return { chapters, loading: needFetch && query.isLoading };
}

/** The chapters plus the one playing now (updates every half second while `active`). */
export function useCurrentChapter(active = true) {
  const { chapters, loading } = useChapters();
  const times = usePlaybackClock(active && chapters.length > 0, 500);
  const position = times?.position ?? 0;
  // The last chapter's end is the real length once the player knows it.
  const list = useMemo(() => {
    if (!chapters.length || !times?.duration) return chapters;
    const last = chapters[chapters.length - 1];
    return last.end == null ? [...chapters.slice(0, -1), { ...last, end: times.duration }] : chapters;
  }, [chapters, times?.duration]);
  return { chapters: list, loading, current: chapterAt(list, position), position };
}
