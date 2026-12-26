import type { NewsCategoryDto } from '@vcraft/contracts';
import { NEWS_CATEGORIES } from '@vcraft/domain';
import { buttonVariants } from '@vcraft/ui';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { DataUnavailable } from '@/components/data-unavailable';
import { EmptyState } from '@/components/states/empty-state';
import { Link } from '@/i18n/navigation';
import { LiveNews, LiveNewsCount, LiveNewsList } from './live-news-list';
import type { NewsResult } from './news-api';

interface NewsViewProps {
  result: NewsResult;
  /** Bộ lọc `?household=` đang áp dụng. */
  householdSlug?: string | undefined;
  category?: NewsCategoryDto | undefined;
  children?: ReactNode;
}

/** Trang tin tức công khai: đầu trang, danh sách tin (ghim trước) và liên kết "Xem thêm" theo con trỏ. */
export function NewsView({
  result,
  householdSlug,
  category: selectedCategory,
  children,
}: NewsViewProps) {
  const t = useTranslations('indexPages.news');
  const category = useTranslations('indexPages.news.categories');
  const nav = useTranslations('nav');
  const items = result.status === 'ok' ? result.page.data : [];
  const nextCursor = result.status === 'ok' ? result.page.nextCursor : null;
  // Numbered pages when the page came with totals (GH#202); the cursor link is the fallback.
  const counters = result.status === 'ok' && 'totalPages' in result.page ? result.page : null;
  const householdName = items.find((n) => n.householdSlug === householdSlug)?.householdName;
  const categoryHref = (value?: NewsCategoryDto) => ({
    pathname: '/tin-tuc' as const,
    query: {
      ...(householdSlug ? { household: householdSlug } : {}),
      ...(value ? { category: value } : {}),
    },
  });
  const categoryClass = (active: boolean) =>
    `inline-flex min-h-11 items-center rounded-chip border px-3 py-2 text-small transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-clay ${active ? 'border-clay bg-clay/12 text-clay-ink' : 'border-ink/15 text-ash hover:border-clay hover:text-clay-ink'}`;

  const query = new URLSearchParams({
    limit: String(counters?.pageSize ?? Math.max(items.length, 1)),
    ...(counters ? { page: String(counters.page) } : {}),
    ...(selectedCategory ? { category: selectedCategory } : {}),
    ...(householdSlug ? { householdSlug } : {}),
  }).toString();

  const view = (
    <div className="mx-auto max-w-editorial px-gutter pt-12 pb-section-tail">
      <header className="flex max-w-prose-vn flex-col gap-3">
        <h1 className="text-h1">{t('title')}</h1>
        <p className="text-ash">{t('lead')}</p>
        {result.status === 'ok' ? <LiveNewsCount /> : null}
      </header>

      <nav aria-label={t('categoryFilter')} className="mt-6 flex flex-wrap gap-2">
        <Link
          href={categoryHref()}
          aria-current={selectedCategory === undefined ? 'page' : undefined}
          className={categoryClass(selectedCategory === undefined)}
        >
          {t('allNews')}
        </Link>
        {NEWS_CATEGORIES.map((value) => (
          <Link
            key={value}
            href={categoryHref(value)}
            aria-current={selectedCategory === value ? 'page' : undefined}
            className={categoryClass(selectedCategory === value)}
          >
            {category(value)}
          </Link>
        ))}
      </nav>

      {householdSlug && (
        <p className="mt-6 text-small text-ash">
          {t('filteredBy', { name: householdName ?? householdSlug })}{' '}
          <Link href="/tin-tuc" className="text-clay underline underline-offset-4">
            {t('clearFilter')}
          </Link>
        </p>
      )}

      {children}

      {result.status === 'unavailable' && (
        <DataUnavailable className="mt-10" message={t('unavailable')} />
      )}
      {result.status === 'ok' ? (
        <LiveNewsList
          empty={
            <EmptyState
              className="mt-10"
              illustration="scroll"
              title={t('empty')}
              description={t('emptyHint')}
              action={
                <Link
                  href={householdSlug ? '/tin-tuc' : '/san-pham'}
                  className={buttonVariants({ variant: 'secondary' })}
                >
                  {householdSlug ? t('clearFilter') : nav('products')}
                </Link>
              }
            />
          }
        />
      ) : null}

      {!counters && nextCursor && (
        <p className="mt-8">
          <Link
            href={{
              pathname: '/tin-tuc',
              query: {
                cursor: nextCursor,
                ...(householdSlug && { household: householdSlug }),
                ...(selectedCategory && { category: selectedCategory }),
              },
            }}
            className="text-clay underline underline-offset-4"
          >
            {t('more')} →
          </Link>
        </p>
      )}
    </div>
  );
  return result.status === 'ok' ? (
    <LiveNews initial={result.page} query={query}>
      {view}
    </LiveNews>
  ) : (
    view
  );
}
