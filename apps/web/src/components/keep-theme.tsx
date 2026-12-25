'use client';

import { useLayoutEffect } from 'react';
import { chosenTheme } from '@/lib/theme';

/**
 * Puts the viewer's light/dark choice back on a freshly rendered `<html>`. `THEME_SCRIPT` runs only while a
 * document is parsed, but React also builds a new `<html>` in the browser: when the language changes (the
 * root layout is keyed by locale) and for a 404 or a crash. Without this the page falls back to the OS theme.
 * A layout effect, so the wrong palette is never painted.
 */
export function KeepTheme() {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const theme = chosenTheme();
    if (theme && root.dataset.theme !== theme) root.dataset.theme = theme;
  }, []);
  return null;
}
