'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { UsdReference } from '@/components/usd-reference';

/** Pieces, shipping (agreed by phone, never invented here) and the total. */
export function OrderTotals({
  totalVnd,
  pieces,
  households,
}: {
  totalVnd: number;
  pieces: number;
  households: number;
}) {
  const t = useTranslations('cart');
  const format = useFormatter();
  return (
    <dl className="flex flex-col gap-2 text-small">
      <div className="flex justify-between gap-4">
        <dt className="text-ash">
          {t('subtotal')} ({t('pieces', { count: pieces })})
        </dt>
        <dd className="tabular-nums">{format.number(totalVnd, 'vnd')}</dd>
      </div>
      <div className="flex justify-between gap-4">
        <dt className="text-ash">{t('shipping')}</dt>
        <dd>{t('shippingLater')}</dd>
      </div>
      {households > 1 ? (
        <div className="text-ash">
          <dt className="sr-only">{t('shipping')}</dt>
          <dd>{t('parcels', { count: households })}</dd>
        </div>
      ) : null}
      <div className="mt-2 flex items-baseline justify-between gap-4 border-ink/10 border-t pt-4">
        <dt className="text-body font-medium">{t('total')}</dt>
        <dd className="text-right">
          <span className="font-display text-h3 text-ink tabular-nums type-soft">
            {format.number(totalVnd, 'vnd')}
          </span>
          <UsdReference vnd={totalVnd} className="block text-small text-ash" />
        </dd>
      </div>
    </dl>
  );
}
