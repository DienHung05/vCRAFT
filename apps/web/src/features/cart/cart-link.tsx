'use client';

import { ShoppingCart } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { useCart } from './use-cart';

/** Cart icon of the header, with the number of pieces; the badge pops when that number changes. */
export function CartLink() {
  const t = useTranslations('cart');
  const { lines } = useCart();
  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  return (
    <Link
      href="/gio-hang"
      aria-label={count > 0 ? t('labelCount', { count }) : t('label')}
      className="relative grid size-9 shrink-0 place-items-center rounded-input text-ink transition-colors hover:bg-ink/6"
    >
      <ShoppingCart aria-hidden className="size-5" />
      {count > 0 ? (
        <span
          key={count}
          aria-hidden="true"
          data-testid="cart-count"
          className="absolute -top-0.5 -right-0.5 grid h-[1.125rem] min-w-[1.125rem] animate-badge-pop place-items-center rounded-chip bg-clay px-1 text-[0.6875rem] leading-none font-semibold text-paper tabular-nums"
        >
          {count > 99 ? '99+' : count}
        </span>
      ) : null}
    </Link>
  );
}
