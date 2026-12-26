import { ChevronDown } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Breadcrumbs } from '@/components/breadcrumbs';
import { GuideText } from '@/features/help/guide-text';
import { StillAsking } from '@/features/help/still-asking';
import { faqGroups, plainText, readGuide } from '@/lib/help/guides';
import { resolveLocale } from '@/lib/locale';
import { jsonLd, pageMetadata } from '@/lib/seo/page-metadata';

export async function generateMetadata({
  params,
}: PageProps<'/[locale]/hoi-dap'>): Promise<Metadata> {
  const locale = await resolveLocale(params);
  const t = await getTranslations('help.faq');
  return pageMetadata({ locale, href: '/hoi-dap', title: t('title'), description: t('lead') });
}

/** Frequently asked questions by topic; each answer opens in place and works without JavaScript. */
export default async function FaqPage({ params }: PageProps<'/[locale]/hoi-dap'>) {
  const locale = await resolveLocale(params);
  const [t, common, guide] = await Promise.all([
    getTranslations('help.faq'),
    getTranslations('common'),
    readGuide('faq', locale),
  ]);
  const groups = faqGroups(guide);
  const faqLd = jsonLd({
    '@type': 'FAQPage',
    mainEntity: groups.flatMap((group) =>
      group.questions.map((question) => ({
        '@type': 'Question',
        name: question.title,
        acceptedAnswer: { '@type': 'Answer', text: plainText(question.blocks) },
      })),
    ),
  });
  return (
    <article className="mx-auto flex max-w-prose-vn flex-col gap-10 px-gutter pt-10 pb-section-tail">
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD from our own data, `<` escaped. */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: faqLd }} />
      <Breadcrumbs items={[{ label: common('home'), href: '/' }, { label: t('title') }]} />
      <header className="flex flex-col gap-3">
        <h1 className="text-h1">{t('title')}</h1>
        <p className="text-ash">{t('lead')}</p>
      </header>
      <nav aria-label={t('toc')}>
        <ul className="flex flex-wrap gap-2">
          {groups.map((group) => (
            <li key={group.id}>
              <a
                href={`#${group.id}`}
                className="inline-flex min-h-10 items-center rounded-chip px-4 text-small ring-1 ring-ink/15 transition-colors hover:bg-ink/6"
              >
                {group.title}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      {groups.map((group) => (
        <section
          key={group.id}
          id={group.id}
          aria-labelledby={`${group.id}-title`}
          className="scroll-mt-24"
        >
          <h2 id={`${group.id}-title`} className="text-h3">
            {group.title}
          </h2>
          <div className="mt-2 divide-y divide-ink/10 border-ink/10 border-b">
            {group.questions.map((question) => (
              <details key={question.title} className="group">
                <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 font-medium transition-colors hover:text-clay [&::-webkit-details-marker]:hidden">
                  {question.title}
                  <ChevronDown
                    aria-hidden
                    className="size-5 shrink-0 text-ash transition-transform duration-200 ease-out group-open:rotate-180 motion-reduce:transition-none"
                  />
                </summary>
                <div className="flex flex-col gap-3 pb-5 text-ink/85">
                  <GuideText blocks={question.blocks} />
                </div>
              </details>
            ))}
          </div>
        </section>
      ))}
      <StillAsking other="guide" />
    </article>
  );
}
