import { db } from '@/lib/db';
import { RECENT_SEARCHES_MAX } from '@/config/app';

export const recentSearches = {
  list: () => db.searches.orderBy('at').reverse().limit(RECENT_SEARCHES_MAX).toArray(),
  async add(q) {
    await db.searches.put({ q, at: Date.now() });
    const all = await db.searches.orderBy('at').reverse().toArray();
    const extra = all.slice(RECENT_SEARCHES_MAX).map((r) => r.q);
    if (extra.length) await db.searches.bulkDelete(extra);
  },
  remove: (q) => db.searches.delete(q),
  clear: () => db.searches.clear(),
};
