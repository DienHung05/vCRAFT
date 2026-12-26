'use client';

import type { RetailClient } from '@vcraft/api-client';
import type { RetailOptionsDto, RetailOrderDto, RetailPaymentMethodDto } from '@vcraft/contracts';
import { Button, Card } from '@vcraft/ui';
import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { FormAlert } from '@/features/auth/fields';
import { MethodOptions } from '@/features/checkout/method-options';
import { PaymentCheckout } from '@/features/payments/payment-parts';
import { type RetailErrorKey, retailErrorKey } from './retail-client';

/** `mm:ss` until `iso`, ticking each second; `null` once it has passed. */
function useTimeLeft(iso: string | null): string | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = iso ? Math.floor((Date.parse(iso) - now) / 1_000) : 0;
  if (seconds <= 0) return null;
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Step 3 after ordering online: the QR or the provider's page, the time left, and another way to pay. */
export function PaymentWait({
  order,
  client,
  orderKey,
  onChange,
}: {
  order: RetailOrderDto;
  client: RetailClient;
  orderKey: string | null;
  onChange: (order: RetailOrderDto) => void;
}) {
  const t = useTranslations('retail.order');
  const live = useTranslations('payments.live');
  const errors = useTranslations('retail.errors');
  const format = useFormatter();
  const { payment } = order;
  const pending = payment?.status === 'PENDING' && payment.checkout !== null ? payment : null;
  const until = pending?.expiresAt ?? order.expiresAt;
  const left = useTimeLeft(until);
  const [options, setOptions] = useState<RetailOptionsDto | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [method, setMethod] = useState<RetailPaymentMethodDto>(order.method);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<RetailErrorKey | null>(null);

  const pay = async (next: RetailPaymentMethodDto) => {
    setBusy(true);
    setError(null);
    try {
      onChange(await client.pay(order.code, orderKey, next));
      setChoosing(false);
    } catch (cause) {
      setError(retailErrorKey(cause));
    } finally {
      setBusy(false);
    }
  };
  const choose = () => {
    setChoosing(true);
    if (!options)
      client.options().then(setOptions, (cause) => {
        setChoosing(false);
        setError(retailErrorKey(cause));
      });
  };

  return (
    <Card className="flex flex-col gap-6 p-5 sm:p-8" data-print-hide="">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <p className="font-display text-h2 text-ink tabular-nums type-soft">
          {format.number(order.totalVnd, 'vnd')}
        </p>
        {left ? (
          <p className="font-medium tabular-nums" aria-hidden="true">
            {t('timeLeft', { time: left })}
          </p>
        ) : null}
      </div>
      {error ? <FormAlert tone="error">{errors(error)}</FormAlert> : null}

      {pending ? (
        <>
          <PaymentCheckout payment={pending} />
          <p role="status" className="flex items-start gap-2.5 text-small text-ash">
            <span
              aria-hidden="true"
              className="mt-1.5 size-2 shrink-0 rounded-full bg-clay motion-safe:animate-pulse"
            />
            {pending.checkout?.type === 'DEMO' ? live('waitingDemo') : live('waiting')}{' '}
            {until ? t('awaitingHint', { time: format.dateTime(new Date(until), 'stamp') }) : null}
          </p>
        </>
      ) : (
        <div className="flex flex-col gap-4">
          <p role="status">{t('payFailed')}</p>
          <Button
            disabled={busy}
            className="self-stretch sm:self-start"
            onClick={() => void pay(order.method)}
          >
            {t('retryPay')}
          </Button>
        </div>
      )}

      {choosing ? (
        options ? (
          <div className="flex flex-col gap-4">
            <MethodOptions
              legend={t('changeMethod')}
              options={options}
              totalVnd={order.totalVnd}
              value={method}
              onChange={setMethod}
            />
            <Button
              variant="secondary"
              disabled={busy || (pending !== null && method === order.method)}
              className="self-stretch sm:self-start"
              onClick={() => void pay(method)}
            >
              {t('switchTo')}
            </Button>
          </div>
        ) : null
      ) : (
        <button
          type="button"
          onClick={choose}
          className="min-h-11 self-start text-small text-clay underline underline-offset-4 hover:text-ink"
        >
          {t('changeMethod')}
        </button>
      )}
    </Card>
  );
}
