'use client';

import { ApiError } from '@vcraft/api-client';
import { useCallback, useEffect, useState } from 'react';
import { useLatestRequest } from '@/lib/use-latest-request';

interface Page<T> {
  data: T[];
  nextCursor: string | null;
}

/** A cursor list that starts over when `fetchPage` changes (a new filter); late answers are dropped. */
export function useRetailPages<T extends { id: string }>(
  fetchPage: (cursor?: string) => Promise<Page<T>>,
) {
  const [rows, setRows] = useState<T[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed' | 'signed-out'>('loading');
  const latest = useLatestRequest();

  const load = useCallback(
    async (cursor?: string) => {
      const id = cursor ? latest.peek() : latest.begin();
      try {
        const page = await fetchPage(cursor);
        if (!latest.isCurrent(id)) return;
        setRows((current) => (cursor ? [...current, ...page.data] : page.data));
        setNext(page.nextCursor);
        setState('ready');
      } catch (error) {
        if (!latest.isCurrent(id)) return;
        setState(error instanceof ApiError && error.status === 401 ? 'signed-out' : 'failed');
      }
    },
    [fetchPage, latest],
  );
  useEffect(() => {
    setState('loading');
    void load();
  }, [load]);

  return { rows, next, state, load };
}
