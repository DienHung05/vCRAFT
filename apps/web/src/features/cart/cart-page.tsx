'use client';

import { RETAIL_MAX_QUANTITY } from '@vcraft/domain';
import { Button, buttonVariants, Card, cn } from '@vcraft/ui';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { EmptyState } from '@/components/states/empty-state';
import { ErrorState } from '@/components/states/error-state';
import { ListSkeleton } from '@/components/states/skeletons';
import { Link } from '@/i18n/navigation';
import { textFor } from '@/lib/localized-text';
import { notify } from '@/lib/notify';
import { cartStore } from './cart-store';
import { OrderTotals } from './order-totals';
import { ProductThumb } from './product-thumb';
import { QuantityStepper } from './quantity-stepper';
import { byHousehold, type PricedLine, useCart, usePricedLines } from './use-cart';

/** The cart: pieces grouped by the household that sends them, and one summary that leads to the checkout. */
export function CartPage() {
  const t = useTranslations('cart');
  const { lines, ready } = useCart();
  const cart = usePricedLines(lines, ready);

  if (ready && lines.length === 0) {
    return (
      <EmptyState
        illustration="bowl"
        title={t('empty')}
        description={t('emptyHint')}
        action={
          <Link href="/san-pham" className={buttonVariants({})}>
            {t('browse')}
          </Link>
        }
      />
    );
  }
  if (cart.status === 'loading')
    return <ListSkeleton label={t('loading')} className="" rows={2} withHeader={false} />;
  if (cart.status === 'failed')
    return <ErrorState message={t('loadFailed')} onRetry={() => void cart.reload()} />;

  const groups = byHousehold(cart.lines);
  return (
    <div className="grid items-start gap-8 lg:grid-cols-12 lg:gap-12">
      <div className="flex flex-col gap-8 lg:col-span-8">
        {cart.gone.length > 0 ? (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-ink/15 bg-ink/4 px-4 py-3 text-small"
          >
            <p>{t('goneCount', { count: cart.gone.length })}</p>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => cartStore.remove(cart.gone.map((line) => line.productId))}
            >
              {t('clearGone')}
            </Button>
          </div>
        ) : null}
        {groups.map((group) => (
          <section key={group.household.slug} aria-label={group.household.name}>
            <h2 className="font-sans text-body font-semibold text-ink">
              {t('from', {
                household: group.household.name,
              })}
            </h2>
            <ul className="mt-3 divide-y divide-ink/10 border-ink/10 border-y">
              {group.lines.map((line) => (
                <CartRow key={line.productId} line={line} />
              ))}
            </ul>
          </section>
        ))}
        <p className="text-small text-ash">
          {t.rich('bulk', {
            max: RETAIL_MAX_QUANTITY,
            link: (chunks) => (
              <Link
                href="/yeu-cau-bao-gia/moi"
                className="text-clay underline underline-offset-4 hover:text-ink"
              >
                {chunks}
              </Link>
            ),
          })}
        </p>
      </div>

      {cart.lines.length > 0 ? (
        <Card className="flex flex-col gap-5 p-5 md:p-6 lg:sticky lg:top-24 lg:col-span-4">
          <h2 className="text-h3">{t('summary')}</h2>
          <OrderTotals totalVnd={cart.totalVnd} pieces={cart.pieces} households={groups.length} />
          <Link href="/dat-hang" className={cn(buttonVariants({ size: 'lg' }), 'w-full')}>
            {t('checkout')}
          </Link>
          <p className="text-small text-ash">{t('shippingNote')}</p>
          <Link
            href="/san-pham"
            className="inline-flex min-h-11 items-center self-start text-small text-clay underline underline-offset-4 hover:text-ink"
          >
            {t('continue')}
          </Link>
        </Card>
      ) : null}
    </div>
  );
}

function CartRow({ line }: { line: PricedLine }) {
  const t = useTranslations('cart');
  const locale = useLocale();
  const format = useFormatter();
  const { product, quantity, max } = line;
  const name = textFor(locale, product.name, product.nameEn);
  const href = { pathname: '/san-pham/[slug]' as const, params: { slug: product.slug } };

  const remove = () => {
    const { lines } = cartStore.getSnapshot();
    const index = lines.findIndex((other) => other.productId === line.productId);
    const removed = lines[index];
    cartStore.remove([line.productId]);
    if (removed)
      notify.info(t('removed', { name }), {
        label: t('undo'),
        onClick: () => cartStore.restore(removed, index),
      });
  };

  return (
    <li className="grid grid-cols-[5rem_1fr] gap-x-4 gap-y-3 py-5 sm:grid-cols-[6rem_1fr_auto]">
      <Link href={href} tabIndex={-1} aria-hidden="true" className="sm:row-span-2">
        <ProductThumb product={product} className="w-full" />
      </Link>
      <div className="flex min-w-0 flex-col gap-1">
        <h3 className="font-sans text-body font-medium">
          <Link href={href} className="text-ink hover:text-clay">
            {name}
          </Link>
        </h3>
        <p className="text-small text-ash">
          {t('each', { price: format.number(product.priceVnd, 'vnd') })}
        </p>
        {max <= 5 ? <p className="text-small text-ash">{t('left', { count: max })}</p> : null}
      </div>
      <p className="col-start-2 font-medium tabular-nums sm:col-start-3 sm:row-start-1 sm:text-right">
        {format.number(product.priceVnd * quantity, 'vnd')}
      </p>
      <div className="col-start-2 flex flex-wrap items-center gap-x-4 gap-y-2 sm:col-span-2">
        {max > 1 ? (
          <QuantityStepper
            name={name}
            value={quantity}
            max={max}
            onChange={(next) => cartStore.setQuantity(line.productId, next)}
          />
        ) : null}
        <button
          type="button"
          onClick={remove}
          aria-label={t('remove', { name })}
          className="min-h-11 rounded-input text-small text-ash underline underline-offset-4 transition-colors hover:text-ink"
        >
          {t('removeShort')}
        </button>
      </div>
    </li>
  );
}
