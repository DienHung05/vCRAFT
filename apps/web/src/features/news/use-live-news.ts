'use client';

import type { NewsListDto, NewsPageDto, NewsSummaryDto } from '@vcraft/contracts';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { watchNews } from './watch-news';

export type NewsPage = NewsListDto | NewsPageDto;

interface LiveState {
  /** The server-rendered page this state belongs to; a new one (another page, a filter) starts over. */
  initial: NewsPage;
  page: NewsPage;
  /** Newer page held back while the reader is further down the list. */
  waiting: NewsPage | null;
  /** Slugs that arrived while the page was open. */
  fresh: ReadonlySet<string>;
}

const shown = (item: NewsSummaryDto) => [
  item.slug,
  item.title,
  item.summary,
  item.category,
  item.pinned,
  item.publishedAt,
  item.cover?.url,
  item.sourceName,
];
const signature = (page: NewsPage) =>
  JSON.stringify([page.data.map(shown), 'total' in page ? page.total : null]);

/** Stories of `next` that are new, not older ones moving up because another was withdrawn. */
export function arrivals(before: NewsPage, next: NewsPage): string[] {
  const known = new Set(before.data.map((item) => item.slug));
  // ISO timestamps, so text order is time order.
  const newest =
    before.data
      .map((item) => item.publishedAt)
      .sort()
      .at(-1) ?? '';
  return next.data
    .filter((item) => !known.has(item.slug) && item.publishedAt > newest)
    .map((item) => item.slug);
}

const start = (initial: NewsPage): LiveState => ({
  initial,
  page: initial,
  waiting: null,
  fresh: new Set(),
});
const applied = (state: LiveState, next: NewsPage): LiveState => ({
  ...state,
  page: next,
  waiting: null,
  fresh: new Set([...state.fresh, ...arrivals(state.page, next)]),
});

/**
 * Keeps a server-rendered news page up to date. `query` is the `GET /news` query it was rendered from. The stream
 * opens when `area` comes near the screen. With `hold`, a change waits for `show()` while that returns true.
 */
export function useLiveNews(
  initial: NewsPage,
  query: string,
  area: RefObject<HTMLElement | null>,
  hold?: () => boolean,
) {
  const [state, setState] = useState(() => start(initial));
  const [live, setLive] = useState(false);
  const holdRef = useRef(hold);
  useEffect(() => {
    holdRef.current = hold;
  });
  if (state.initial !== initial) setState(start(initial));

  useEffect(() => {
    const element = area.current;
    if (!element) return;
    const aborted = new AbortController();
    let seen: string | null = null;
    let stop = () => {};

    const load = async (version: string) => {
      if (version === seen) return;
      seen = version;
      try {
        // The version in the URL gives the CDN a fresh entry that every reader of this version shares.
        const res = await fetch(`/api/v1/news?${query}&v=${version}`, { signal: aborted.signal });
        if (!res.ok) throw new Error(String(res.status));
        const next = (await res.json()) as NewsPage;
        if (seen !== version || !Array.isArray(next.data)) return;
        const wait = holdRef.current?.() ?? false;
        setState((current) => {
          if (signature(current.page) === signature(next)) return { ...current, waiting: null };
          return wait ? { ...current, waiting: next } : applied(current, next);
        });
      } catch {
        // Asked again when the stream reconnects and repeats the version.
        if (seen === version) seen = null;
      }
    };
    const begin = () => {
      stop = watchNews((version) => void load(version), setLive);
    };

    if (typeof IntersectionObserver === 'undefined') begin();
    const near =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(
            (entries) => {
              if (!entries.some((entry) => entry.isIntersecting)) return;
              near?.disconnect();
              begin();
            },
            { rootMargin: '400px' },
          );
    near?.observe(element);
    return () => {
      aborted.abort();
      near?.disconnect();
      stop();
    };
  }, [area, query]);

  return {
    page: state.page,
    fresh: state.fresh,
    waiting: state.waiting ? arrivals(state.page, state.waiting).length : null,
    live,
    show: () =>
      setState((current) => (current.waiting ? applied(current, current.waiting) : current)),
  };
}
