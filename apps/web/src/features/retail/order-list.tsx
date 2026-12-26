'use client';

import type { RetailClient } from '@vcraft/api-client';
import type { RetailOrderDto } from '@vcraft/contracts';
import { Button, buttonVariants } from '@vcraft/ui';
import { useFormatter, useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import { EmptyState } from '@/components/states/empty-state';
import { ErrorState } from '@/components/states/error-state';
import { ListSkeleton } from '@/components/states/skeletons';
import { ProductThumb } from '@/features/cart/product-thumb';
import { Link, useRouter } from '@/i18n/navigation';
import { hasAuthCookie } from '@/lib/auth/session-cookie';
import { primeOrder, retailClient } from './retail-client';
import { OrderStatusBadge, piecesOf } from './retail-status';
import { savedOrders } from './saved-orders';
import { UnlockForm } from './unlock-form';

/** Orders of this device looked up at once; older ones open by code and phone number. */
const DEVICE_ORDERS = 10;

const newestFirst = (orders: readonly RetailOrderDto[]) =>
  [...new Map(orders.map((order) => [order.code, order])).values()].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );

/** The buyer's orders: the account's own, those placed on this device, and a form to find any other. */
export function OrderList({ client }: { client?: RetailClient }) {
  const t = useTranslations('retail.list');
  const cart = useTranslations('cart');
  const router = useRouter();
  const api = client ?? retailClient();
  const [orders, setOrders] = useState<RetailOrderDto[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    const [mine, device] = await Promise.all([
      hasAuthCookie(document.cookie)
        ? api.mine().catch(() => null)
        : Promise.resolve({ data: [], nextCursor: null }),
      Promise.allSettled(
        savedOrders()
          .slice(0, DEVICE_ORDERS)
          .map(({ code, key }) => api.get(code, key)),
      ),
    ]);
    const local = device.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
    if (!mine && local.length === 0) return setFailed(true);
    setOrders(newestFirst([...(mine?.data ?? []), ...local]));
    setNext(mine?.nextCursor ?? null);
  }, [api]);
  useEffect(() => void load(), [load]);

  const more = async (cursor: string) => {
    try {
      const page = await api.mine(cursor);
      setOrders((current) => newestFirst([...(current ?? []), ...page.data]));
      setNext(page.nextCursor);
    } catch {
      setFailed(true);
    }
  };

  return (
    <div className="grid items-start gap-10 lg:grid-cols-12 lg:gap-12">
      <div className="flex flex-col gap-6 lg:col-span-8">
        {failed ? <ErrorState message={t('loadFailed')} onRetry={() => void load()} /> : null}
        {orders === null ? (
          failed ? null : (
            <ListSkeleton label={t('loading')} className="" rows={3} withHeader={false} />
          )
        ) : orders.length === 0 ? (
          <EmptyState
            illustration="scroll"
            title={t('empty')}
            description={t('emptyHint')}
            action={
              <Link href="/san-pham" className={buttonVariants({ variant: 'secondary' })}>
                {cart('browse')}
              </Link>
            }
          />
        ) : (
          <ul className="divide-y divide-ink/10 border-ink/10 border-y">
            {orders.map((order) => (
              <OrderRow key={order.code} order={order} />
            ))}
          </ul>
        )}
        {next ? (
          <Button variant="secondary" className="self-start" onClick={() => void more(next)}>
            {t('more')}
          </Button>
        ) : null}
        <p className="text-small text-ash">
          {t.rich('quotes', {
            link: (chunks) => (
              <Link
                href="/yeu-cau-bao-gia"
                className="text-clay underline underline-offset-4 hover:text-ink"
              >
                {chunks}
              </Link>
            ),
          })}
        </p>
      </div>
      <section aria-labelledby="find-title" className="flex flex-col gap-4 lg:col-span-4">
        <h2 id="find-title" className="text-h3">
          {t('findTitle')}
        </h2>
        <p className="text-small text-ash">{t('findText')}</p>
        <UnlockForm
          client={api}
          onOpen={(order) => {
            primeOrder(order);
            router.push({ pathname: '/don-hang/[code]', params: { code: order.code } });
          }}
        />
      </section>
    </div>
  );
}

function OrderRow({ order }: { order: RetailOrderDto }) {
  const t = useTranslations('retail.list');
  const format = useFormatter();
  const items = order.parcels.flatMap((parcel) => parcel.items);
  return (
    <li className="group relative flex flex-wrap items-center gap-x-5 gap-y-3 py-5">
      <div className="flex -space-x-4" aria-hidden="true">
        {items.slice(0, 3).map((item) => (
          <ProductThumb
            key={item.id}
            product={item}
            className="w-14 rounded-card ring-2 ring-paper"
          />
        ))}
      </div>
      <div className="min-w-0 flex-1">
        <h2 className="font-mono text-body font-medium tracking-wide text-ink">
          {/* The whole row opens the order. */}
          <Link
            href={{ pathname: '/don-hang/[code]', params: { code: order.code } }}
            aria-label={t('open', { code: order.code })}
            className="transition-colors group-hover:text-clay after:absolute after:inset-0"
          >
            {order.code}
          </Link>
        </h2>
        <p className="text-small text-ash">
          {format.dateTime(new Date(order.createdAt), 'long')} ·{' '}
          {t('pieces', { count: piecesOf(order.parcels) })}
        </p>
      </div>
      <div className="flex w-full items-center justify-between gap-4 sm:w-auto sm:flex-col sm:items-end sm:gap-1">
        <span className="font-medium tabular-nums">{format.number(order.totalVnd, 'vnd')}</span>
        <OrderStatusBadge status={order.status} />
      </div>
    </li>
  );
}
