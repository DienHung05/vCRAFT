'use client';

import { cn } from '@vcraft/ui';
import { useTranslations } from 'next-intl';

/** "Updating live" with a dot, shown only while the page really is connected; its line is always reserved. */
export function LiveNewsStatus({
  live,
  fresh,
  className,
}: {
  live: boolean;
  /** How many stories arrived while the page was open; announced to screen readers. */
  fresh: number;
  className?: string;
}) {
  const t = useTranslations('indexPages.news');
  return (
    <div className={cn('min-h-6 text-small text-ash', className)}>
      <p
        data-testid="news-live"
        className={cn(
          'inline-flex items-center gap-2 transition-opacity duration-(--duration-base)',
          live ? 'opacity-100' : 'invisible opacity-0',
        )}
      >
        <span
          aria-hidden="true"
          className="size-2 rounded-full bg-celadon motion-safe:animate-pulse"
        />
        {t('live')}
      </p>
      <p role="status" className="sr-only">
        {fresh > 0 ? t('liveAdded', { count: fresh }) : ''}
      </p>
    </div>
  );
}
