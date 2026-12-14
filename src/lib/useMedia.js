import { useSyncExternalStore } from 'react';

const PHONE = '(max-width: 767.98px)';

/** Whether a CSS media query matches now — and re-renders when that changes. */
export function useMedia(query) {
  return useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia?.(query);
      mq?.addEventListener?.('change', onChange);
      return () => mq?.removeEventListener?.('change', onChange);
    },
    () => !!window.matchMedia?.(query).matches,
    () => false,
  );
}

/** Phones (the bottom bar, the bottom sheet, the docked mini player). */
export const usePhone = () => useMedia(PHONE);
export const isPhoneNow = () => !!window.matchMedia?.(PHONE).matches;
