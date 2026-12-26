'use client';

import { RETAIL_MAX_QUANTITY } from '@vcraft/domain';
import { Button, buttonVariants, cn } from '@vcraft/ui';
import { Check, ShoppingCart } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Link, useRouter } from '@/i18n/navigation';
import { notify } from '@/lib/notify';
import { cartStore } from './cart-store';
import { QuantityStepper } from './quantity-stepper';

/** How long the button says "added" before it can be read as a button again. */
const ADDED_MS = 2_000;

/**
 * Buy this piece now, or put it in the cart (ADR-0030). "Buy" is a plain link, so it works before the page is
 * interactive, and it leaves the cart alone. The quantity shows only when more than one piece is left.
 */
export function BuyButtons({
  productId,
  name,
  stock,
}: {
  productId: string;
  name: string;
  stock: number;
}) {
  const t = useTranslations('cart');
  const router = useRouter();
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState(false);
  const max = Math.min(stock, RETAIL_MAX_QUANTITY);

  useEffect(() => {
    if (!added) return;
    const timer = window.setTimeout(() => setAdded(false), ADDED_MS);
    return () => window.clearTimeout(timer);
  }, [added]);

  const addToCart = () => {
    const outcome = cartStore.add(productId, quantity, stock);
    const view = { label: t('view'), onClick: () => router.push('/gio-hang') };
    if (outcome === 'failed') return notify.error(t('failed'));
    if (outcome === 'full') return notify.info(t('allInCart'), view);
    setAdded(true);
    notify.success(t('added'), view);
  };

  return (
    <div className="@container flex flex-col gap-4">
      {max > 1 ? (
        <div className="flex items-center gap-4">
          <span className="text-small text-ash">{t('quantity')}</span>
          <QuantityStepper name={name} value={quantity} max={max} onChange={setQuantity} />
        </div>
      ) : null}
      {/* Side by side; in a column too narrow for both labels the second one takes its own row. */}
      <div className="flex flex-wrap gap-3">
        <Link
          href={{ pathname: '/dat-hang', query: { product: productId, quantity } }}
          className={cn(buttonVariants({ size: 'lg' }), 'flex-1 basis-24 px-4')}
        >
          {t('buy')}
        </Link>
        <Button
          size="lg"
          variant="secondary"
          onClick={addToCart}
          className="flex-[1.7] px-3 text-small @sm:px-5 @sm:text-body"
        >
          {added ? (
            <Check aria-hidden className="size-5 text-celadon" />
          ) : (
            <ShoppingCart aria-hidden className="size-5" />
          )}
          {t('add')}
        </Button>
      </div>
    </div>
  );
}
