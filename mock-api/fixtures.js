// Sample data for the mock API. The first three ids are the playable demo videos from
// Google's own IFrame API docs; the rest are well-known public videos used as stand-ins.
// Titles/channels are refreshed from YouTube's public oEmbed endpoint when it is reachable.

const day = 86_400_000;
const ago = (d) => new Date(Date.now() - d * day).toISOString();

export const CATALOG = [
  {
    id: 'M7lc1UVf-VE', title: 'YouTube Developers Live: Embedded Web Player Customization', channelTitle: 'Google for Developers', durationSec: 1344, publishedAt: ago(4000), viewCount: 2_400_000, categoryId: '28',
    // Sample chapters (mock only) so the Chapters panel has something to show.
    description: 'How to customise the embedded YouTube player.\n\n0:00 Welcome\n1:12 The embed code\n4:05 Player parameters\n9:30 The IFrame API\n15:48 Events and errors\n20:10 Q&A',
  },
  { id: 'bHQqvYy5KYo', title: 'Sample video from the IFrame API docs', channelTitle: 'Google for Developers', durationSec: 262, publishedAt: ago(3800), viewCount: 840_000, categoryId: '28' },
  { id: 'FAtdv94yzp4', title: 'Another sample from the IFrame API docs', channelTitle: 'Google for Developers', durationSec: 211, publishedAt: ago(3700), viewCount: 520_000, categoryId: '28' },
  { id: 'jfKfPfyJRdk', title: 'lofi hip hop radio — beats to relax/study to', channelTitle: 'Lofi Girl', durationSec: 0, publishedAt: ago(900), viewCount: 1_200_000, liveStatus: 'live', categoryId: '10' },
  { id: 'dQw4w9WgXcQ', title: 'Rick Astley — Never Gonna Give You Up (Official Video)', channelTitle: 'Rick Astley', durationSec: 213, publishedAt: ago(5600), viewCount: 1_600_000_000, categoryId: '10' },
  { id: '9bZkp7q19f0', title: 'PSY — GANGNAM STYLE (Official Music Video)', channelTitle: 'officialpsy', durationSec: 253, publishedAt: ago(5200), viewCount: 5_300_000_000, categoryId: '10' },
  { id: 'kJQP7kiw5Fk', title: 'Luis Fonsi — Despacito ft. Daddy Yankee', channelTitle: 'Luis Fonsi', durationSec: 282, publishedAt: ago(3200), viewCount: 8_700_000_000, categoryId: '10' },
  { id: 'JGwWNGJdvx8', title: 'Ed Sheeran — Shape of You (Official Music Video)', channelTitle: 'Ed Sheeran', durationSec: 264, publishedAt: ago(3100), viewCount: 6_400_000_000, categoryId: '10' },
  { id: 'RgKAFK5djSk', title: 'Wiz Khalifa — See You Again ft. Charlie Puth', channelTitle: 'Wiz Khalifa', durationSec: 238, publishedAt: ago(3500), viewCount: 6_300_000_000, categoryId: '10' },
  { id: 'OPf0YbXqDm0', title: 'Mark Ronson — Uptown Funk ft. Bruno Mars', channelTitle: 'Mark Ronson', durationSec: 271, publishedAt: ago(3600), viewCount: 5_300_000_000, categoryId: '10' },
  { id: 'hT_nvWreIhg', title: 'OneRepublic — Counting Stars', channelTitle: 'OneRepublic', durationSec: 284, publishedAt: ago(4300), viewCount: 4_100_000_000, categoryId: '10' },
  { id: 'fJ9rUzIMcZQ', title: 'Queen — Bohemian Rhapsody (Official Video Remastered)', channelTitle: 'Queen Official', durationSec: 359, publishedAt: ago(5400), viewCount: 1_900_000_000, categoryId: '10' },
];

// Special ids for testing edge cases.
export const SPECIAL = {
  AAAAAAAAAAA: 'notFound',
  BBBBBBBBBBB: 'notEmbeddable',
  LLLLLLLLLLL: 'live',
  UUUUUUUUUUU: 'upcoming',
};

export function fullVideo(base) {
  return {
    id: base.id,
    title: base.title,
    channelId: base.channelId ?? `UC_${base.channelTitle?.replace(/\W+/g, '').slice(0, 16) || 'unknown'}`,
    channelTitle: base.channelTitle ?? 'YouTube',
    thumbnailUrl: base.thumbnailUrl ?? `https://i.ytimg.com/vi/${base.id}/mqdefault.jpg`,
    durationSec: base.durationSec ?? 0,
    publishedAt: base.publishedAt ?? null,
    liveStatus: base.liveStatus ?? 'none',
    embeddable: base.embeddable ?? true,
    madeForKids: base.madeForKids ?? false,
    description: base.description ?? '',
    categoryId: base.categoryId ?? '',
    tags: [],
    viewCount: base.viewCount ?? null,
    likeCount: null,
  };
}

export function summary(v) {
  const { description, categoryId, tags, likeCount, ...rest } = fullVideo(v);
  return rest;
}
