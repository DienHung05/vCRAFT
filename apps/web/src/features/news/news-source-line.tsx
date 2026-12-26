import type { NewsSummaryDto } from '@vcraft/contracts';
import { useFormatter, useTranslations } from 'next-intl';

type SourceFields = Pick<
  NewsSummaryDto,
  'sourceName' | 'sourceUrl' | 'sourcePublishedAt' | 'aiWritten'
>;

/**
 * Where a story comes from: "Nguồn: <publisher>, <date>" linking to the original (GH#314), plain text when it
 * has a name but no link, or a note that AI wrote it. Renders nothing for the village's own news.
 */
export function NewsSourceLine({
  item,
  className = 'text-small text-ash',
}: {
  item: SourceFields;
  className?: string;
}) {
  const t = useTranslations('indexPages.news');
  const format = useFormatter();
  if (item.aiWritten)
    return (
      <p className={className} data-testid="news-ai">
        {t('aiWritten')}
      </p>
    );
  if (!item.sourceName) return null;
  const label = item.sourcePublishedAt
    ? t('sourceLine', {
        name: item.sourceName,
        date: format.dateTime(new Date(item.sourcePublishedAt), 'long'),
      })
    : t('sourceLineNoDate', { name: item.sourceName });
  return (
    <p className={className} data-testid="news-source">
      {item.sourceUrl ? (
        <a
          href={item.sourceUrl}
          target="_blank"
          rel="noopener nofollow"
          className="break-words text-clay underline underline-offset-4"
        >
          {label}
        </a>
      ) : (
        label
      )}
    </p>
  );
}
