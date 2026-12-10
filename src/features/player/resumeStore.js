import { db } from '@/lib/db';

// "Continue where you left off": the last video and its position. Saved every few seconds while a
// video plays, so it lives in localStorage on purpose — NOT in the settings table: every write
// there wakes every useSettings() reader and re-rendered the whole app every 5 seconds.
const KEY = 'calmplay-resume';

/** @returns {{ video: object, positionSec: number } | null} */
function read() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY));
    return v?.video?.id ? v : null;
  } catch {
    return null;
  }
}

export const resumeStore = {
  get: read,

  /** @param {{ video: object, positionSec: number } | null} value */
  set(value) {
    try {
      if (value) localStorage.setItem(KEY, JSON.stringify(value));
      else localStorage.removeItem(KEY);
    } catch { /* storage blocked: resume just won't happen */ }
  },

  /**
   * Read once at start-up. Older versions kept this in the settings table: move it over, once.
   * @returns {Promise<{ video: object, positionSec: number } | null>}
   */
  async load() {
    try {
      const old = await db.settings.get('resume');
      if (old) {
        await db.settings.delete('resume');
        if (old.value?.video?.id) this.set(old.value);
      }
    } catch { /* database unavailable: use what localStorage has */ }
    return read();
  },
};
