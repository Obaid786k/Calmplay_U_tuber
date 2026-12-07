// Installed-app share target: "Share → Calmplay" opens /?title=&text=&url=.
// Read once at startup, before ShareHandler clears the address bar, so every part of the
// app (e.g. resume in PlayerProvider) sees the same answer.
const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();

export const SHARED_TEXT = [params.get('url'), params.get('text'), params.get('title')].filter(Boolean).join(' ');
