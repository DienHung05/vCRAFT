'use client';

import type { RetailOrderDto, RetailParcelDto } from '@vcraft/contracts';
import { Badge, Logo, SealStamp } from '@vcraft/ui';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { UsdReference } from '@/components/usd-reference';
import { ProductThumb } from '@/features/cart/product-thumb';
import { CopyButton } from '@/features/payments/payment-parts';
import { Link } from '@/i18n/navigation';
import { textFor } from '@/lib/localized-text';
import { OrderStatusBadge, ParcelStatusBadge } from './retail-status';
import './receipt.css';

/** The bill: what was bought from whom, for whom, and what has been paid. Prints on its own. */
export function Receipt({ order }: { order: RetailOrderDto }) {
  const t = useTranslations('retail.order');
  const methods = useTranslations('retail.method');
  const format = useFormatter();
  const { contact, payment } = order;
  const stamp = (iso: string) => format.dateTime(new Date(iso), 'fullStamp');
  // Until the order is placed this is only what was ordered; calling it a receipt would claim too much.
  const title = t(order.status === 'PLACED' ? 'title' : 'titleOrder');
  const refundDue = payment?.refundDueVnd ?? 0;
  const refunded = payment?.refundedVnd ?? 0;

  return (
    <div className="receipt-shadow">
      <article
        data-receipt=""
        aria-label={title}
        className="receipt-slip rounded-t-card bg-surface"
      >
        <header className="flex items-start justify-between gap-4 px-5 pt-6 sm:px-8 sm:pt-8">
          <div className="flex min-w-0 flex-col gap-3">
            <Logo size={28} />
            <div>
              <h2 className="text-h2">{title}</h2>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-mono font-medium tracking-wider" data-testid="order-code">
                  {order.code}
                </span>
                <span data-print-hide="">
                  <CopyButton value={order.code} label={t('copyCode')} />
                </span>
              </p>
            </div>
          </div>
          {order.status === 'PLACED' ? (
            <SealStamp size={64} className="-rotate-6" />
          ) : (
            <OrderStatusBadge status={order.status} />
          )}
        </header>

        <dl className="mt-6 grid gap-x-8 gap-y-4 px-5 text-small sm:grid-cols-2 sm:px-8">
          <Fact label={t('contact')}>
            <span className="font-medium">{contact.name}</span>
            <br />
            {contact.phone}
            <br />
            {[contact.addressLine, contact.ward, contact.province].filter(Boolean).join(', ')}
          </Fact>
          <div className="flex flex-col gap-4">
            <Fact label={t('orderedAt')}>{stamp(order.createdAt)}</Fact>
            <Fact label={t('method')}>
              {methods(order.method)}{' '}
              {order.demo ? <Badge tone="outline">{t('demo')}</Badge> : null}
              <span className="block text-ash">
                {payment?.paidAt
                  ? t('paidAt', { time: stamp(payment.paidAt) })
                  : order.method === 'COD' && order.status === 'PLACED'
                    ? t('payOnDelivery')
                    : null}
              </span>
            </Fact>
          </div>
          {contact.note ? (
            <Fact label={t('note')} className="sm:col-span-2">
              “{contact.note}”
            </Fact>
          ) : null}
        </dl>

        <div className="mt-6 px-5 sm:px-8">
          {order.parcels.map((parcel) => (
            <Parcel key={parcel.id} parcel={parcel} placed={order.status === 'PLACED'} />
          ))}
        </div>

        <div className="mx-5 border-ink/25 border-t border-dashed pt-5 pb-6 sm:mx-8">
          <p className="flex items-baseline justify-between gap-4">
            <span className="font-medium">{t('total')}</span>
            <span className="text-right">
              <span className="font-display text-h2 text-ink tabular-nums type-soft">
                {format.number(order.totalVnd, 'vnd')}
              </span>
              <UsdReference vnd={order.totalVnd} className="block text-small text-ash" />
            </span>
          </p>
          <p className="mt-2 text-small text-ash">{t('shippingNote')}</p>
          {refundDue > 0 ? (
            <p className="mt-2 text-small font-medium">
              {t('refundDue', { amount: format.number(refundDue, 'vnd') })}
            </p>
          ) : null}
          {refunded > 0 ? (
            <p className="mt-2 text-small font-medium">
              {t('refunded', { amount: format.number(refunded, 'vnd') })}
            </p>
          ) : null}
          {order.demo ? <p className="mt-2 text-small text-ash">{t('demoNote')}</p> : null}
        </div>
      </article>
    </div>
  );
}

function Fact({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={className}>
      <dt className="text-ash">{label}</dt>
      <dd className="mt-0.5 break-words">{children}</dd>
    </div>
  );
}

function Parcel({ parcel, placed }: { parcel: RetailParcelDto; placed: boolean }) {
  const t = useTranslations('retail.order');
  const locale = useLocale();
  const format = useFormatter();
  return (
    <section
      aria-label={parcel.household.name}
      className="border-ink/25 border-t border-dashed py-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h3 className="font-sans text-body font-semibold text-ink">{parcel.household.name}</h3>
        {placed ? <ParcelStatusBadge status={parcel.status} /> : null}
      </div>
      {parcel.cancelReason && parcel.status === 'CANCELLED' ? (
        <p className="mt-1 text-small text-ash">{t('reason', { reason: parcel.cancelReason })}</p>
      ) : null}
      {parcel.shippingNote ? (
        <p className="mt-1 text-small text-ash">{t('shipped', { note: parcel.shippingNote })}</p>
      ) : null}
      <ul className="mt-4 flex flex-col gap-4">
        {parcel.items.map((item) => (
          <li key={item.id} className="flex items-start gap-4 text-small">
            <ProductThumb product={item} className="w-14" />
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                <Link
                  href={{ pathname: '/san-pham/[slug]', params: { slug: item.slug } }}
                  className="hover:text-clay"
                >
                  {textFor(locale, item.name, item.nameEn)}
                </Link>
              </p>
              <p className="text-ash">
                {item.quantity} × {format.number(item.unitPriceVnd, 'vnd')}
              </p>
              <Link
                data-print-hide=""
                href={{ pathname: '/truy-xuat/[code]', params: { code: item.traceCode } }}
                className="text-clay underline underline-offset-4"
              >
                {t('trace')}
              </Link>
            </div>
            <p className="tabular-nums">
              {format.number(item.unitPriceVnd * item.quantity, 'vnd')}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
