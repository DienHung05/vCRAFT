'use client';

import { Card } from '@vcraft/ui';
import { ChevronDown } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { OrderTotals } from '@/features/cart/order-totals';
import { ProductThumb } from '@/features/cart/product-thumb';
import { byHousehold, type PricedLine } from '@/features/cart/use-cart';
import { textFor } from '@/lib/localized-text';

export interface Summary {
  lines: readonly PricedLine[];
  totalVnd: number;
  pieces: number;
}

/** What is being bought: a sticky card beside the steps, folded into one line above them on phones. */
export function OrderSummary({ summary }: { summary: Summary }) {
  const t = useTranslations('checkout');
  const format = useFormatter();
  return (
    <>
      <details className="group rounded-card bg-surface ring-1 ring-ink/10 lg:hidden">
        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 text-small [&::-webkit-details-marker]:hidden">
          <span className="font-medium">{t('showSummary')}</span>
          <ChevronDown
            aria-hidden
            className="size-4 text-ash transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
          />
          <span className="ml-auto font-medium tabular-nums">
            {format.number(summary.totalVnd, 'vnd')}
          </span>
        </summary>
        <div className="flex flex-col gap-5 border-ink/10 border-t p-4">
          <Lines lines={summary.lines} />
          <OrderTotals {...summary} households={byHousehold(summary.lines).length} />
        </div>
      </details>
      <Card className="sticky top-24 hidden flex-col gap-5 p-6 lg:flex">
        <h2 className="text-h3">{t('summary')}</h2>
        <Lines lines={summary.lines} />
        <OrderTotals {...summary} households={byHousehold(summary.lines).length} />
      </Card>
    </>
  );
}

function Lines({ lines }: { lines: readonly PricedLine[] }) {
  const locale = useLocale();
  const format = useFormatter();
  return (
    <ul className="flex max-h-[22rem] flex-col gap-4 overflow-y-auto overscroll-contain">
      {lines.map(({ productId, product, quantity }) => (
        <li key={productId} className="flex items-start gap-3 text-small">
          <ProductThumb product={product} className="w-14" />
          <div className="min-w-0 flex-1">
            <p className="font-medium">{textFor(locale, product.name, product.nameEn)}</p>
            <p className="text-ash">
              {quantity} × {format.number(product.priceVnd, 'vnd')}
            </p>
          </div>
          <p className="tabular-nums">{format.number(product.priceVnd * quantity, 'vnd')}</p>
        </li>
      ))}
    </ul>
  );
}
