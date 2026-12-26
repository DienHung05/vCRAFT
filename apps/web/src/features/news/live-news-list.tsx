'use client';

import type { NewsSummaryDto } from '@vcraft/contracts';
import { Badge, Button } from '@vcraft/ui';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { createContext, type ReactNode, type RefObject, use, useRef } from 'react';
import { flushSync } from 'react-dom';
import { ImageSlot } from '@/components/image-slot';
import { UrlPagination } from '@/components/url-pagination';
import { Reveal } from '@/experience/motion/reveal';
import { altFor, photoFromUrl, slotPhoto, tintOf } from '@/features/catalog/view-models';
import { Link } from '@/i18n/navigation';
import { LiveNewsStatus } from './live-news-status';
import { NewsSourceLine } from './news-source-line';
import { type NewsPage, useLiveNews } from './use-live-news';

type Live = ReturnType<typeof useLiveNews> & { area: RefObject<HTMLDivElement | null> };
const LiveNewsContext = createContext<Live | null>(null);
function useNews(): Live {
  const live = use(LiveNewsContext);
  if (!live) throw new Error('news parts need <LiveNews>');
  return live;
}

/** Holds one page of the public news list and keeps it current for the count, the list and the page bar. */
export function LiveNews({
  initial,
  query,
  children,
}: {
  initial: NewsPage;
  query: string;
  children: ReactNode;
}) {
  const area = useRef<HTMLDivElement>(null);
  // Somebody reading further down keeps their place; the new stories wait behind a button.
  const live = useLiveNews(initial, query, area, () => {
    const top = area.current?.getBoundingClientRect().top ?? 0;
    return top < 0;
  });
  return <LiveNewsContext value={{ ...live, area }}>{children}</LiveNewsContext>;
}

export function LiveNewsCount() {
  const t = useTranslations('indexPages.news');
  const { page, live, fresh } = useNews();
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <p className="text-small text-ash">
        {t('count', { count: 'total' in page ? page.total : page.data.length })}
      </p>
      <LiveNewsStatus live={live} fresh={fresh.size} />
    </div>
  );
}

/** The stories, newest first after the pinned ones, with the numbered page bar. */
export function LiveNewsList({ empty }: { empty: ReactNode }) {
  const t = useTranslations('indexPages.news');
  const { page, fresh, waiting, show, area } = useNews();
  const reveal = () => {
    flushSync(show);
    // Pinned stories stay on top, so the new one can be further down than the start of the list.
    const first = area.current?.querySelector('li[data-fresh]');
    (first ?? area.current)?.scrollIntoView();
    first?.querySelector<HTMLElement>('h2 a')?.focus({ preventScroll: true });
  };
  return (
    <div ref={area} className="scroll-mt-24">
      {waiting !== null ? (
        <div className="pointer-events-none sticky top-20 z-10 flex h-0 justify-center">
          <Button size="sm" className="pointer-events-auto shadow-warm" onClick={reveal}>
            {t('showNew', { count: waiting })}
          </Button>
        </div>
      ) : null}
      {page.data.length === 0 ? (
        empty
      ) : (
        <ul
          aria-label={t('listLabel')}
          className="mt-8 divide-y divide-ink/10 border-ink/10 border-t"
        >
          {page.data.map((item, index) => (
            <li
              key={item.slug}
              data-fresh={fresh.has(item.slug) || undefined}
              className="min-w-0 scroll-mt-20"
            >
              <NewsRow item={item} index={index} fresh={fresh.has(item.slug)} />
            </li>
          ))}
        </ul>
      )}
      {'totalPages' in page ? (
        <div className="mt-12">
          <UrlPagination
            kind="news"
            page={page.page}
            totalPages={page.totalPages}
            total={page.total}
            pageSize={page.pageSize}
          />
        </div>
      ) : null}
    </div>
  );
}

function NewsRow({
  item: n,
  index,
  fresh,
}: {
  item: NewsSummaryDto;
  index: number;
  fresh: boolean;
}) {
  const t = useTranslations('indexPages.news');
  const category = useTranslations('indexPages.news.categories');
  const format = useFormatter();
  const locale = useLocale();
  return (
    <Reveal delay={(index % 3) * 40}>
      {/* One chronological row: cover, story, provenance. Grid placement keeps the text
            column aligned whether or not the story has a photo. */}
      <article className="grid grid-cols-1 gap-4 py-6 sm:grid-cols-[14rem_minmax(0,1fr)] sm:gap-x-6 sm:gap-y-2 lg:grid-cols-[16rem_minmax(0,1fr)_14rem]">
        <div className="sm:row-span-2 lg:row-span-1">
          {n.cover ? (
            <ImageSlot
              alt={altFor(locale, n.cover.alt || n.title, n.cover.altEn)}
              tint={tintOf(n.slug)}
              ratio="3/2"
              {...slotPhoto(
                photoFromUrl(
                  n.cover.url,
                  altFor(locale, n.cover.alt || n.title, n.cover.altEn),
                  n.cover.variants,
                ),
              )}
              sizes="(min-width: 1024px) 16rem, (min-width: 640px) 14rem, 100vw"
            />
          ) : null}
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2 text-small text-ash">
            {fresh && <Badge tone="celadon">{t('new')}</Badge>}
            {n.pinned && <Badge tone="seal">{t('pinned')}</Badge>}
            <Badge tone="clay">{category(n.category)}</Badge>
            <time dateTime={n.publishedAt}>{format.dateTime(new Date(n.publishedAt), 'long')}</time>
          </div>
          <h2 className="text-h3 text-balance break-words">
            <Link
              href={{ pathname: '/tin-tuc/[slug]', params: { slug: n.slug } }}
              className="transition-colors hover:text-clay"
            >
              {n.title}
            </Link>
          </h2>
          <p className="max-w-prose-vn text-ash">{n.summary}</p>
          <p className="text-small text-ash">
            {n.householdSlug && n.householdName ? (
              <Link
                href={{ pathname: '/tin-tuc', query: { household: n.householdSlug } }}
                className="text-clay underline underline-offset-4"
              >
                {t('byHousehold', { name: n.householdName })}
              </Link>
            ) : (
              t('village')
            )}
          </p>
        </div>
        <div className="text-small text-ash lg:text-right">
          <NewsSourceLine item={n} />
        </div>
      </article>
    </Reveal>
  );
}
