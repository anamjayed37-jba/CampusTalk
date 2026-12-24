import { useEffect } from 'react';

let activeLockCount = 0;
let savedHtmlOverflow = '';
let savedBodyOverflow = '';

/**
 * Ref-counted scroll lock across both <html> and <body> so stacked modals
 * and mobile browsers (iOS Safari, Android Chrome, in-app WebViews) lock
 * scrolling cleanly without shifting fixed overlay coordinates.
 */
export function useBodyScrollLock(locked: boolean) {
  useEffect(() => {
    if (!locked || typeof document === 'undefined') return;
    const html = document.documentElement;
    const body = document.body;

    if (activeLockCount === 0) {
      savedHtmlOverflow = html.style.overflow;
      savedBodyOverflow = body.style.overflow;
      html.style.overflow = 'hidden';
      body.style.overflow = 'hidden';
    }
    activeLockCount += 1;

    return () => {
      activeLockCount = Math.max(0, activeLockCount - 1);
      if (activeLockCount === 0) {
        html.style.overflow = savedHtmlOverflow;
        body.style.overflow = savedBodyOverflow;
      }
    };
  }, [locked]);
}
