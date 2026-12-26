'use client';

import { cn } from '@vcraft/ui';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';

const TABS = [
  { key: 'bulk', href: '/studio/don-hang' },
  { key: 'retail', href: '/studio/don-mua-le' },
] as const;

/** The two kinds of orders of a household: shares of bulk orders, and pieces bought from the product page. */
export function OrderTabs({ current }: { current: 'bulk' | 'retail' }) {
  const t = useTranslations('studio.orderTabs');
  return (
    <nav aria-label={t('label')}>
      <ul className="inline-flex gap-1 rounded-input bg-ink/6 p-1">
        {TABS.map(({ key, href }) => (
          <li key={key}>
            <Link
              href={href}
              aria-current={key === current ? 'page' : undefined}
              className={cn(
                'flex min-h-10 items-center rounded-input px-4 text-small transition-colors',
                key === current
                  ? 'bg-surface font-medium text-ink shadow-warm'
                  : 'text-ink/75 hover:text-ink',
              )}
            >
              {t(key)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
