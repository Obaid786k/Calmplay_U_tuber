/** Sleep timer choices: minutes, or 'end' = stop when this video ends. */
export const SLEEP_CHOICES = [
  { value: 15, label: '15 minutes' },
  { value: 30, label: '30 minutes' },
  { value: 45, label: '45 minutes' },
  { value: 60, label: '1 hour' },
  { value: 'end', label: 'End of this video' },
];

/**
 * @typedef {{ endsAt: number, minutes: number } | { atEnd: true } | null} Sleep
 * @param {number | 'end' | null} choice
 * @returns {Sleep}
 */
export function makeSleep(choice, now = Date.now()) {
  if (choice == null) return null;
  if (choice === 'end') return { atEnd: true };
  return { endsAt: now + choice * 60_000, minutes: choice };
}

/** Has the timer run out? */
export const sleepDue = (sleep, now = Date.now()) => !!sleep?.endsAt && now >= sleep.endsAt;

/** Short label for the button: "23m", "End". */
export function sleepLabel(sleep, now = Date.now()) {
  if (!sleep) return '';
  if (sleep.atEnd) return 'End';
  return `${Math.max(1, Math.ceil((sleep.endsAt - now) / 60_000))}m`;
}

/** Sentence for the toast when it's set. */
export function sleepSetText(sleep) {
  if (!sleep) return 'Sleep timer off';
  if (sleep.atEnd) return 'Stopping after this video';
  return sleep.minutes === 60 ? 'Pausing in 1 hour' : `Pausing in ${sleep.minutes} minutes`;
}
