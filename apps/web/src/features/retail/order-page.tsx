'use client';

import type { RetailClient } from '@vcraft/api-client';
import type { RetailOrderDto } from '@vcraft/contracts';
import { Button, buttonVariants } from '@vcraft/ui';
import { Link2, Printer } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { ErrorState } from '@/components/states/error-state';
import { ListSkeleton } from '@/components/states/skeletons';
import { CheckoutSteps } from '@/features/checkout/steps';
import { PAYMENT_POLL_MS } from '@/features/payments/payment-parts';
import { Link } from '@/i18n/navigation';
import { notify } from '@/lib/notify';
import { PaymentWait } from './payment-wait';
import { Receipt } from './receipt';
import { isLockedOut, primedOrder, retailClient, retailErrorKey } from './retail-client';
import { isFresh, orderKey, orderSecret, saveOrder } from './saved-orders';
import { UnlockForm } from './unlock-form';

/** A placed order changes when a household packs or sends it, so its page looks again now and then. */
const PLACED_POLL_MS = 30_000;

/** Takes the secret of a private link (`#k=…`) out of the address bar and keeps it on this device. */
function takeLinkSecret(code: string): void {
  const secret = /^#k=([A-Za-z0-9_-]{43,86})$/.exec(window.location.hash)?.[1];
  if (!secret) return;
  saveOrder({ code, key: secret });
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
}

/**
 * One retail order (ADR-0030). While it awaits an online payment this is the third step of the checkout; once
 * placed it is the receipt, the fourth. It opens with the secret kept on this device, the private link, the
 * buyer's session, or the phone number of the order.
 */
export function OrderPage({ code, client }: { code: string; client?: RetailClient }) {
  const t = useTranslations('retail.order');
  const errors = useTranslations('retail.errors');
  const format = useFormatter();
  const api = client ?? retailClient();
  const [order, setOrder] = useState<RetailOrderDto | null>(() => primedOrder(code));
  const [gate, setGate] = useState<'loading' | 'open' | 'locked' | 'failed'>(
    order ? 'open' : 'loading',
  );
  const [credential, setCredential] = useState<string | null>(null);
  const [fresh, setFresh] = useState(false);
  const [asking, setAsking] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  const load = useCallback(async () => {
    try {
      setOrder(await api.get(code, orderKey(code)));
      setGate('open');
    } catch (cause) {
      setGate((before) =>
        // A failed refresh keeps the receipt that is already on screen.
        before === 'open' ? before : isLockedOut(cause) ? 'locked' : 'failed',
      );
    }
  }, [api, code]);

  useEffect(() => {
    takeLinkSecret(code);
    setCredential(orderKey(code));
    setFresh(isFresh(code));
    void load();
  }, [code, load]);

  const status = order?.status;
  useEffect(() => {
    if (gate !== 'open' || (status !== 'AWAITING_PAYMENT' && status !== 'PLACED')) return;
    const refresh = () => {
      if (!document.hidden) void load();
    };
    const timer = window.setInterval(
      refresh,
      status === 'PLACED' ? PLACED_POLL_MS : PAYMENT_POLL_MS,
    );
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [gate, status, load]);

  // The payment went through while the buyer watched: bring the thank-you into view.
  const before = useRef(status);
  useEffect(() => {
    if (before.current === 'AWAITING_PAYMENT' && status === 'PLACED') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      heading.current?.focus({ preventScroll: true });
    }
    before.current = status;
  }, [status]);

  if (gate === 'loading') return <ListSkeleton label={t('loading')} rows={3} />;
  if (gate === 'failed')
    return (
      <div className="mx-auto max-w-editorial px-gutter pt-10 pb-section">
        <ErrorState message={t('loadFailed')} onRetry={() => void load()} />
      </div>
    );
  if (gate === 'locked' || !order)
    return (
      <div className="mx-auto flex max-w-md flex-col gap-5 px-gutter pt-12 pb-section">
        <h1 className="text-h2">{t('unlockTitle', { code })}</h1>
        <p className="text-ash">{t('unlockText')}</p>
        <UnlockForm
          code={code}
          client={api}
          onOpen={(found, phone) => {
            setOrder(found);
            setCredential(phone);
            setGate('open');
          }}
        />
      </div>
    );

  const awaiting = order.status === 'AWAITING_PAYMENT';
  const placed = order.status === 'PLACED';
  const justPlaced = placed && fresh;
  const paid = order.payment?.status === 'PAID';
  const secret = orderSecret(code);
  const active = order.parcels.some((parcel) => ['NEW', 'PREPARING'].includes(parcel.status));

  const title = awaiting
    ? t('awaiting')
    : justPlaced
      ? t('thanks')
      : placed
        ? t('placed')
        : t(order.status === 'EXPIRED' ? 'expired' : 'cancelled');
  const lead = justPlaced
    ? order.method === 'COD'
      ? t('thanksCod', { total: format.number(order.totalVnd, 'vnd') })
      : t(order.demo ? 'thanksDemo' : 'thanksPaid')
    : order.status === 'EXPIRED'
      ? t('expiredHint')
      : order.cancelReason
        ? t('reason', { reason: order.cancelReason })
        : null;

  const cancel = async () => {
    setCancelling(true);
    try {
      setOrder(await api.cancel(code, credential));
      notify.success(t('cancelDone'));
    } catch (cause) {
      notify.error(errors(retailErrorKey(cause)));
      void load();
    } finally {
      setCancelling(false);
      setAsking(false);
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}${window.location.pathname}#k=${secret}`,
      );
      notify.success(t('linkCopied'));
    } catch {
      notify.error(errors('default'));
    }
  };

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 px-gutter pt-8 pb-section">
      <div data-print-hide="" className="flex flex-col gap-6">
        {awaiting || justPlaced ? (
          <CheckoutSteps current={awaiting ? 'confirm' : 'receipt'} />
        ) : null}
        <header>
          <h1 ref={heading} tabIndex={-1} className="text-balance text-h1 outline-none">
            {title}
          </h1>
          {lead ? <p className="mt-3 max-w-prose-vn text-ash">{lead}</p> : null}
          {justPlaced && order.contact.email ? (
            <p className="mt-2 max-w-prose-vn text-small text-ash">
              {t('emailed', { email: order.contact.email })}
            </p>
          ) : null}
        </header>
      </div>

      {awaiting ? (
        <PaymentWait
          // A new attempt starts with its own choices and errors.
          key={order.payment?.referenceCode ?? 'none'}
          order={order}
          client={api}
          orderKey={credential}
          onChange={setOrder}
        />
      ) : null}

      <Receipt order={order} />

      <div data-print-hide="" className="flex flex-col gap-8">
        <div className="flex flex-wrap gap-3">
          {placed ? (
            <Button variant="secondary" onClick={() => window.print()}>
              <Printer aria-hidden className="size-4" />
              {t('print')}
            </Button>
          ) : null}
          {secret ? (
            <Button variant="secondary" onClick={() => void copyLink()}>
              <Link2 aria-hidden className="size-4" />
              {t('copyLink')}
            </Button>
          ) : null}
          {order.canCancel ? (
            <Button variant="ghost" onClick={() => setAsking(true)}>
              {t('cancel')}
            </Button>
          ) : null}
        </div>

        {placed && active ? (
          <section aria-labelledby="next-title">
            <h2 id="next-title" className="text-h3">
              {t('nextTitle')}
            </h2>
            <ol className="mt-3 flex max-w-prose-vn list-decimal flex-col gap-2 pl-5 marker:text-ash">
              <li>{t('next1', { phone: order.contact.phone })}</li>
              <li>{t('next2')}</li>
              <li>{t('next3')}</li>
            </ol>
          </section>
        ) : null}

        <div className="flex flex-wrap gap-3 border-ink/10 border-t pt-6">
          {awaiting ? null : (
            <Link href="/san-pham" className={buttonVariants({})}>
              {t('more')}
            </Link>
          )}
          <Link href="/don-hang" className={buttonVariants({ variant: 'secondary' })}>
            {t('all')}
          </Link>
        </div>
      </div>

      <ConfirmDialog
        open={asking}
        title={t('cancelTitle')}
        tone="seal"
        confirmLabel={t('cancel')}
        cancelLabel={t('keep')}
        confirmDisabled={cancelling}
        onConfirm={() => void cancel()}
        onClose={() => setAsking(false)}
      >
        <p className="text-ash">
          {t('cancelText')} {paid ? t('cancelRefund') : null}
        </p>
      </ConfirmDialog>
    </div>
  );
}
