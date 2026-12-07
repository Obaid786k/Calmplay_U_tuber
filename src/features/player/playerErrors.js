// YouTube IFrame player onError codes → what we tell the user and what we offer.
export function describePlayerError(code) {
  switch (code) {
    case 2:
      return { title: "That link isn't a playable video", canRetry: false, offerYouTube: false, skip: true };
    case 5:
      return { title: 'The player hit a snag', canRetry: true, offerYouTube: true, skip: false };
    case 100:
      return { title: "This video isn't available any more", canRetry: false, offerYouTube: false, skip: true };
    case 101:
    case 150:
      return { title: "The owner doesn't allow this video outside YouTube", canRetry: false, offerYouTube: true, skip: true };
    case 153:
      return { title: 'Playback is blocked by a configuration problem', canRetry: true, offerYouTube: true, skip: false };
    case 'NOT_EMBEDDABLE':
      return { title: "The owner doesn't allow this video outside YouTube", canRetry: false, offerYouTube: true, skip: true };
    case 'YT_API_LOAD_FAILED':
      return { title: "The video player couldn't load", detail: 'Check your connection, then try again.', canRetry: true, offerYouTube: true, skip: false };
    case 'STALLED':
      return { title: 'This video is taking too long to start', detail: 'YouTube didn\'t start it. Try again, or skip to the next one.', canRetry: true, offerYouTube: true, skip: false };
    case 'UPCOMING':
      return { title: "This premiere hasn't started yet", canRetry: false, offerYouTube: true, skip: true };
    default:
      return { title: 'Something went wrong with this video', canRetry: true, offerYouTube: true, skip: false };
  }
}
