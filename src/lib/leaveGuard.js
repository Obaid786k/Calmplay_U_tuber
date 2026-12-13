/**
 * "Reload / leave this page?" — the browser's own confirm (see LeaveGuard in AppEffects). The
 * app's own reloads (Refresh after an update, Reload after a crash) are meant: they call
 * allowLeave() first, so they never ask.
 */
let allowed = false;

export function allowLeave() { allowed = true; }

export function leaveAllowed() { return allowed; }
