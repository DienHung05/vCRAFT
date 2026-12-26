'use client';

import type { NewsListDto } from '@vcraft/contracts';
import { Badge, cn } from '@vcraft/ui';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useRef } from 'react';
import { ImageSlot } from '@/components/image-slot';
import { altFor, photoFromUrl, slotPhoto, tintOf } from '@/features/catalog/view-models';
import { LiveNewsStatus } from '@/features/news/live-news-status';
import { NewsSourceLine } from '@/features/news/news-source-line';
import { useLiveNews } from '@/features/news/use-live-news';
import { Link } from '@/i18n/navigation';

/** The three newest stories; a story published while the page is open takes its place by itself. */
export function HomeNewsCards({ initial, limit }: { initial: NewsListDto; limit: number }) {
  const t = useTranslations('indexPages.news');
  const format = useFormatter();
  const locale = useLocale();
  const area = useRef<HTMLDivElement>(null);
  const { page, fresh, live } = useLiveNews(initial, `limit=${limit}`, area);
  return (
    <div ref={area}>
      <LiveNewsStatus live={live} fresh={fresh.size} className="mt-2" />
      <ul className="mt-6 grid gap-6 md:grid-cols-3">
        {page.data.map((n) => {
          const alt = altFor(locale, n.cover?.alt || n.title, n.cover?.altEn);
          return (
            <li
              key={n.slug}
              className={cn(
                'flex flex-col gap-3 transition-[opacity,translate] duration-(--duration-slow) ease-clay',
                fresh.has(n.slug) &&
                  'motion-safe:starting:translate-y-3 motion-safe:starting:opacity-0',
              )}
            >
              {n.cover ? (
                <Link
                  href={{ pathname: '/tin-tuc/[slug]', params: { slug: n.slug } }}
                  className="block rounded-card motion-safe:transition-transform motion-safe:duration-(--duration-slow) motion-safe:ease-clay motion-safe:hover:-translate-y-1"
                >
                  <ImageSlot
                    alt={alt}
                    tint={tintOf(n.slug)}
                    ratio="3/2"
                    {...slotPhoto(photoFromUrl(n.cover.url, alt, n.cover.variants))}
                  />
                </Link>
              ) : null}
              <p className="flex flex-wrap items-center gap-2 text-small text-ash">
                {fresh.has(n.slug) ? <Badge tone="celadon">{t('new')}</Badge> : null}
                <time dateTime={n.publishedAt}>
                  {format.dateTime(new Date(n.publishedAt), 'long')}
                </time>
              </p>
              <h3 className="text-[1.25rem] leading-snug">
                <Link
                  href={{ pathname: '/tin-tuc/[slug]', params: { slug: n.slug } }}
                  className="transition-colors hover:text-clay"
                >
                  {n.title}
                </Link>
              </h3>
              <NewsSourceLine item={n} />
            </li>
          );
        })}
      </ul>
    </div>
  );
}
