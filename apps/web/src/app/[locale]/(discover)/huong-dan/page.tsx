import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Breadcrumbs } from '@/components/breadcrumbs';
import { GuideText } from '@/features/help/guide-text';
import { StillAsking } from '@/features/help/still-asking';
import { GUIDE_IDS, readGuide } from '@/lib/help/guides';
import { resolveLocale } from '@/lib/locale';
import { pageMetadata } from '@/lib/seo/page-metadata';

export async function generateMetadata({
  params,
}: PageProps<'/[locale]/huong-dan'>): Promise<Metadata> {
  const locale = await resolveLocale(params);
  const t = await getTranslations('help.guide');
  return pageMetadata({
    locale,
    href: '/huong-dan',
    title: t('title'),
    description: t('lead'),
  });
}

/** The user guide: the assistant's guides in reading order, with a table of contents that stays in view. */
export default async function GuidePage({ params }: PageProps<'/[locale]/huong-dan'>) {
  const locale = await resolveLocale(params);
  const [t, common, guides] = await Promise.all([
    getTranslations('help.guide'),
    getTranslations('common'),
    Promise.all(GUIDE_IDS.map((id) => readGuide(id, locale))),
  ]);
  return (
    <article className="mx-auto max-w-editorial px-gutter pt-10 pb-section-tail">
      <Breadcrumbs items={[{ label: common('home'), href: '/' }, { label: t('title') }]} />
      <header className="mt-8 flex max-w-prose-vn flex-col gap-3">
        <h1 className="text-h1">{t('title')}</h1>
        <p className="text-ash">{t('lead')}</p>
      </header>
      <div className="mt-10 grid items-start gap-10 lg:grid-cols-12 lg:gap-14">
        <nav
          aria-label={t('toc')}
          className="rounded-card bg-surface p-5 ring-1 ring-ink/5 lg:sticky lg:top-24 lg:col-span-4 xl:col-span-3"
        >
          <p className="mb-1 font-medium">{t('toc')}</p>
          <ol className="text-small">
            {guides.map((guide) => (
              <li key={guide.id}>
                <a
                  href={`#${guide.id}`}
                  className="flex min-h-10 items-center text-ink/80 underline-offset-4 hover:text-clay hover:underline"
                >
                  {guide.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>
        <div className="flex max-w-prose-vn flex-col gap-14 lg:col-span-8">
          {guides.map((guide) => (
            <section
              key={guide.id}
              id={guide.id}
              aria-labelledby={`${guide.id}-title`}
              className="flex scroll-mt-24 flex-col gap-3"
            >
              <h2 id={`${guide.id}-title`} className="text-h2">
                {guide.title}
              </h2>
              <GuideText blocks={guide.blocks} />
            </section>
          ))}
          <StillAsking other="faq" />
        </div>
      </div>
    </article>
  );
}
