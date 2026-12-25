'use client';

import { useSyncExternalStore } from 'react';
import { effectiveTheme, parseTheme, type Theme } from './theme';

const DARK_QUERY = '(prefers-color-scheme: dark)';

/** Re-reads the theme when the OS preference or `<html data-theme>` changes. */
function subscribe(onChange: () => void) {
  const media = matchMedia(DARK_QUERY);
  media.addEventListener('change', onChange);
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => {
    media.removeEventListener('change', onChange);
    observer.disconnect();
  };
}

/** The theme on screen right now (browser only). */
export function currentTheme(): Theme {
  return effectiveTheme(
    parseTheme(document.documentElement.dataset.theme),
    matchMedia(DARK_QUERY).matches,
  );
}

/** The theme on screen, kept up to date; null on the server and while hydrating. */
export function useTheme(): Theme | null {
  return useSyncExternalStore<Theme | null>(subscribe, currentTheme, () => null);
}
