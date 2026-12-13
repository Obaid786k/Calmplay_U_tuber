import { formatClock } from '@/lib/format';

/** Turn an ApiError (or anything thrown) into calm words for the user. */
export function friendlyError(err) {
  const code = err?.code;
  switch (code) {
    case 'NOT_AVAILABLE':
      return "This isn't available yet. You can still paste YouTube links to play them.";
    case 'VALIDATION_ERROR':
      return "That request didn't look right.";
    case 'VIDEO_NOT_FOUND':
      return "That video isn't available.";
    case 'RATE_LIMITED':
      return 'Easy does it. Try again in a moment.';
    case 'SEARCH_QUOTA_EXHAUSTED':
      return `Search is resting for today.${backAt(err)}`;
    case 'QUOTA_EXHAUSTED':
      return 'Video details are resting for today. Playing links still works.';
    case 'UPSTREAM_ERROR':
    case 'UPSTREAM_TIMEOUT':
      return "YouTube isn't answering right now.";
    case 'NETWORK':
      return "We can't reach the server right now.";
    case 'TIMEOUT':
      return 'The server is taking too long.';
    default:
      return 'Something went wrong. Please try again.';
  }
}

function backAt(err) {
  if (!err?.retryAfterSec) return '';
  return ` It comes back around ${formatClock(Date.now() + err.retryAfterSec * 1000)}.`;
}

export function shouldRetry(failureCount, err) {
  if ([400, 403, 404, 429].includes(err?.status)) return false;
  if (err?.code === 'SEARCH_QUOTA_EXHAUSTED' || err?.code === 'QUOTA_EXHAUSTED') return false;
  return failureCount < 2;
}
