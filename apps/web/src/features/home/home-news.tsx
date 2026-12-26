import { buttonVariants } from '@vcraft/ui';
import { getTranslations } from 'next-intl/server';
import { DataUnavailable } from '@/components/data-unavailable';
import { EmptyState } from '@/components/states/empty-state';
import { fetchNews } from '@/features/news/news-api';
import { Link } from '@/i18n/navigation';
import { HomeNewsCards } from './home-news-cards';

const HOME_NEWS_LIMIT = 3;

/** The three newest stories, streamed under the static heading; photo and title both open the story. */
export async function HomeNews() {
  const [t, newsResult] = await Promise.all([
    getTranslations('home'),
    fetchNews({ limit: HOME_NEWS_LIMIT }),
  ]);

  if (newsResult.status !== 'ok') {
    return <DataUnavailable className="mt-8 flex flex-col items-start gap-3" />;
  }
  if (newsResult.page.data.length === 0) {
    return (
      <EmptyState
        className="mt-6"
        illustration="scroll"
        headingLevel="h3"
        title={t('news.empty')}
        action={
          <Link href="/tin-tuc" className={buttonVariants({ variant: 'secondary' })}>
            {t('news.all')}
          </Link>
        }
      />
    );
  }
  return <HomeNewsCards initial={newsResult.page} limit={HOME_NEWS_LIMIT} />;
}
