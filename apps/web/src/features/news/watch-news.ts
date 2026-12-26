/** A connection that recycles comes back within a second or two; only a longer gap counts as not live. */
const GAP_MS = 8_000;
/** After an answer the browser does not retry by itself (an older API, a rate limit). */
const REOPEN_MS = 30_000;

/**
 * Follows `GET /news/live` while the tab is visible. `onVersion` gets every version the server announces (also
 * the current one on each reconnect), `onLive` whether the page is being kept up to date. Returns the stop function.
 */
export function watchNews(
  onVersion: (version: string) => void,
  onLive: (live: boolean) => void,
): () => void {
  if (typeof EventSource === 'undefined') return () => {};
  let source: EventSource | null = null;
  let gap: ReturnType<typeof setTimeout> | undefined;
  let reopen: ReturnType<typeof setTimeout> | undefined;

  const close = () => {
    clearTimeout(gap);
    clearTimeout(reopen);
    gap = undefined;
    source?.close();
    source = null;
  };
  const open = () => {
    if (source || document.hidden) return;
    const current = new EventSource('/api/v1/news/live');
    source = current;
    current.onopen = () => {
      clearTimeout(gap);
      gap = undefined;
      onLive(true);
    };
    current.onmessage = (event: MessageEvent<string>) => {
      try {
        const { version } = JSON.parse(event.data) as { version?: unknown };
        if (typeof version === 'string') onVersion(version);
      } catch {
        // Not a message of ours: the next version repairs the page.
      }
    };
    current.onerror = () => {
      gap ??= setTimeout(() => onLive(false), GAP_MS);
      if (current.readyState !== EventSource.CLOSED) return;
      source = null;
      reopen = setTimeout(open, REOPEN_MS);
    };
  };
  const onVisibility = () => {
    if (document.hidden) close();
    else open();
  };

  document.addEventListener('visibilitychange', onVisibility);
  open();
  return () => {
    document.removeEventListener('visibilitychange', onVisibility);
    close();
  };
}
