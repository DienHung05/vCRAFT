import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import type { NewsPageDto, NewsSummaryDto } from '@vcraft/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HomeNewsCards } from '@/features/home/home-news-cards';
import { NewsView } from '@/features/news/news-view';
import { renderVi } from './render';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="/x">{children}</a>,
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/vi/tin-tuc',
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn() }),
}));

class FakeStream {
  static readonly CLOSED = 2;
  static open: FakeStream[] = [];
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(readonly url: string) {
    FakeStream.open.push(this);
  }
  close() {
    this.readyState = 2;
    FakeStream.open = FakeStream.open.filter((s) => s !== this);
  }
}
const announce = async (version: string) => {
  await act(async () => {
    FakeStream.open[0]?.onopen?.();
    FakeStream.open[0]?.onmessage?.({ data: JSON.stringify({ version }) });
  });
};

const story = (slug: string, day: string): NewsSummaryDto => ({
  slug,
  title: `Tin ${slug}`,
  summary: 'Tóm tắt.',
  category: 'GENERAL',
  pinned: false,
  publishedAt: `2026-12-${day}T03:00:00.000Z`,
  householdName: null,
  householdSlug: null,
  sourceName: null,
  sourceUrl: null,
  sourcePublishedAt: null,
  aiWritten: false,
  cover: null,
});
const page = (...data: NewsSummaryDto[]): NewsPageDto => ({
  data,
  nextCursor: null,
  page: 1,
  pageSize: 12,
  total: data.length,
  totalPages: 1,
});
const answer = (next: NewsPageDto) => {
  const fetched = vi.fn(async () => new Response(JSON.stringify(next)));
  vi.stubGlobal('fetch', fetched);
  return fetched;
};
const titles = () =>
  screen.getAllByRole('heading', { name: /^Tin [a-z]$/ }).map((h) => h.textContent);

beforeEach(() => {
  FakeStream.open = [];
  vi.stubGlobal('EventSource', FakeStream);
  vi.stubGlobal('IntersectionObserver', undefined);
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('live village news', () => {
  it('puts a story published meanwhile on the home page by itself', async () => {
    const fetched = answer(page(story('c', '03'), story('b', '02'), story('a', '01')));
    renderVi(<HomeNewsCards limit={3} initial={page(story('b', '02'), story('a', '01'))} />);
    expect(FakeStream.open[0]?.url).toBe('/api/v1/news/live');
    await announce('v2');
    await waitFor(() => expect(titles()).toEqual(['Tin c', 'Tin b', 'Tin a']));
    expect(fetched).toHaveBeenCalledWith('/api/v1/news?limit=3&v=v2', expect.anything());
    expect(screen.getAllByText('Mới')).toHaveLength(1);
    expect(screen.getByRole('status').textContent).toBe('Vừa có 1 tin mới');
    // The same version again, as after a reconnect, asks nothing.
    await announce('v2');
    expect(fetched).toHaveBeenCalledTimes(1);
  });

  it('does not call an older story new when another one is withdrawn', async () => {
    answer(page(story('b', '02'), story('a', '01')));
    renderVi(<HomeNewsCards limit={3} initial={page(story('c', '03'), story('b', '02'))} />);
    await announce('v2');
    await waitFor(() => expect(titles()).toEqual(['Tin b', 'Tin a']));
    expect(screen.queryByText('Mới')).toBeNull();
  });

  it('keeps the place of somebody reading the list and offers the new story', async () => {
    answer(page(story('b', '02'), story('a', '01')));
    renderVi(<NewsView result={{ status: 'ok', page: page(story('a', '01')) }} />);
    vi.spyOn(window.HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      top: -400,
    } as DOMRect);
    await announce('v2');
    const show = await screen.findByRole('button', { name: 'Có 1 tin mới' });
    expect(titles()).toEqual(['Tin a']);
    fireEvent.click(show);
    expect(titles()).toEqual(['Tin b', 'Tin a']);
    expect(screen.getByText('2 tin')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Có 1 tin mới' })).toBeNull();
    expect(document.activeElement?.textContent).toBe('Tin b');
  });

  it('closes the stream in a hidden tab and opens it again on return', async () => {
    answer(page());
    const { unmount } = renderVi(<HomeNewsCards limit={3} initial={page(story('a', '01'))} />);
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(FakeStream.open).toHaveLength(0);
    hidden.mockReturnValue(false);
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(FakeStream.open).toHaveLength(1);
    unmount();
    expect(FakeStream.open).toHaveLength(0);
  });
});
