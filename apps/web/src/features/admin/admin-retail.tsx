'use client';

import type { RetailClient } from '@vcraft/api-client';
import type { AdminRetailOrderDto } from '@vcraft/contracts';
import { RETAIL_ORDER_STATUSES, type RetailOrderStatus } from '@vcraft/domain';
import { Badge, Button, Card } from '@vcraft/ui';
import { useFormatter, useTranslations } from 'next-intl';
import { useCallback, useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { EmptyState } from '@/components/states/empty-state';
import { ErrorState } from '@/components/states/error-state';
import { ListSkeleton } from '@/components/states/skeletons';
import { TextField } from '@/features/auth/fields';
import { retailClient } from '@/features/retail/retail-client';
import { OrderStatusBadge, ParcelStatusBadge, piecesOf } from '@/features/retail/retail-status';
import { useRetailPages } from '@/features/retail/use-retail-pages';
import { notify } from '@/lib/notify';

/** Every retail order for the village board (ADR-0030), and the refunds it settles by hand. */
export function AdminRetail({ client }: { client?: RetailClient }) {
  const t = useTranslations('admin.retail');
  const statuses = useTranslations('retail.status');
  const format = useFormatter();
  const api = client ?? retailClient();
  const [status, setStatus] = useState<RetailOrderStatus | ''>('');
  const [refundDue, setRefundDue] = useState(false);
  const fetchPage = useCallback(
    (cursor?: string) =>
      api.adminOrders({
        ...(status && { status }),
        ...(refundDue && { refundDue: 'true' }),
        ...(cursor && { cursor }),
      }),
    [api, status, refundDue],
  );
  const { rows, next, state, load } = useRetailPages(fetchPage);
  const [asking, setAsking] = useState<AdminRetailOrderDto | null>(null);
  const [note, setNote] = useState('');
  const [short, setShort] = useState(false);
  const [busy, setBusy] = useState(false);
  const owed = (order: AdminRetailOrderDto) =>
    format.number(order.payment?.refundDueVnd ?? 0, 'vnd');

  const refund = async () => {
    if (!asking) return;
    if (note.trim().length < 3) return setShort(true);
    setBusy(true);
    try {
      await api.adminRefund(asking.id, note.trim());
      notify.success(t('refundDone'));
      setAsking(null);
    } catch {
      notify.error(t('refundFailed'));
    }
    await load();
    setBusy(false);
  };

  return (
    <section className="flex max-w-6xl flex-col gap-6" data-testid="admin-retail">
      <header className="flex max-w-prose-vn flex-col gap-2">
        <h1 className="text-h2">{t('title')}</h1>
        <p className="text-ash">{t('lead')}</p>
      </header>
      <fieldset className="flex flex-wrap gap-4">
        <legend className="sr-only">{t('filters')}</legend>
        <label className="flex flex-col gap-1 text-small">
          <span className="text-ash">{t('status')}</span>
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value as RetailOrderStatus | '')}
            className="h-11 rounded-input border border-ink/20 bg-paper px-3 text-body"
          >
            <option value="">{t('all')}</option>
            {RETAIL_ORDER_STATUSES.map((value) => (
              <option key={value} value={value}>
                {statuses(value)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-h-11 items-center gap-2 self-end text-small">
          <input
            type="checkbox"
            checked={refundDue}
            onChange={(event) => setRefundDue(event.target.checked)}
            className="size-5 accent-clay"
          />
          {t('refundDue')}
        </label>
      </fieldset>

      {state === 'loading' ? (
        <ListSkeleton label={t('loading')} className="" rows={3} withHeader={false} />
      ) : state === 'signed-out' ? (
        <p>{t('signIn')}</p>
      ) : state === 'failed' ? (
        <ErrorState message={t('failed')} onRetry={() => void load()} />
      ) : rows.length === 0 ? (
        <EmptyState illustration="scroll" title={t('empty')} description={t('emptyHint')} />
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-ink/10">
            {rows.map((order) => (
              <li
                key={order.id}
                className="grid gap-x-6 gap-y-3 p-5 text-small md:grid-cols-[14rem_1fr_auto]"
              >
                <div>
                  <h2 className="font-mono text-body font-medium tracking-wide text-ink">
                    {order.code}
                  </h2>
                  <p className="text-ash">{format.dateTime(new Date(order.createdAt), 'stamp')}</p>
                  <p className="mt-1">
                    {order.contact.name}
                    <br />
                    {order.contact.phone}
                  </p>
                </div>
                <ul className="flex flex-col gap-1.5">
                  {order.parcels.map((parcel) => (
                    <li key={parcel.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-medium">{parcel.household.name}</span>
                      <span className="text-ash">{t('pieces', { count: piecesOf([parcel]) })}</span>
                      {order.status === 'PLACED' ? (
                        <ParcelStatusBadge status={parcel.status} />
                      ) : null}
                    </li>
                  ))}
                </ul>
                <div className="flex flex-col items-start gap-2 md:items-end">
                  <span className="text-body font-medium tabular-nums">
                    {format.number(order.totalVnd, 'vnd')}
                  </span>
                  <OrderStatusBadge status={order.status} />
                  {order.payment && order.payment.refundDueVnd > 0 ? (
                    <>
                      <Badge tone="seal">{t('owed', { amount: owed(order) })}</Badge>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setNote('');
                          setShort(false);
                          setAsking(order);
                        }}
                      >
                        {t('refund')}
                      </Button>
                    </>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {next ? (
        <Button variant="secondary" className="self-start" onClick={() => void load(next)}>
          {t('more')}
        </Button>
      ) : null}

      <ConfirmDialog
        open={asking !== null}
        title={asking ? t('refundTitle', { amount: owed(asking) }) : ''}
        tone="seal"
        confirmLabel={t('refund')}
        cancelLabel={t('back')}
        confirmDisabled={busy}
        onConfirm={() => void refund()}
        onClose={() => setAsking(null)}
      >
        <p className="text-small text-ash">{t('refundText')}</p>
        <TextField
          label={t('refundNote')}
          maxLength={500}
          className="h-11"
          value={note}
          error={short && note.trim().length < 3 ? t('refundShort') : undefined}
          onChange={(event) => setNote(event.target.value)}
        />
      </ConfirmDialog>
    </section>
  );
}
