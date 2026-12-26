'use client';

import { ApiError, type RetailClient } from '@vcraft/api-client';
import type { AdvanceParcelRequest, HouseholdParcelDto } from '@vcraft/contracts';
import { Button, buttonVariants, Card, cn } from '@vcraft/ui';
import { Phone } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useCallback, useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { EmptyState } from '@/components/states/empty-state';
import { ErrorState } from '@/components/states/error-state';
import { ListSkeleton } from '@/components/states/skeletons';
import { FormAlert, TextAreaField, TextField } from '@/features/auth/fields';
import { ProductThumb } from '@/features/cart/product-thumb';
import { retailClient } from '@/features/retail/retail-client';
import { ParcelStatusBadge } from '@/features/retail/retail-status';
import { useRetailPages } from '@/features/retail/use-retail-pages';
import { Link } from '@/i18n/navigation';
import { textFor } from '@/lib/localized-text';
import { notify } from '@/lib/notify';
import { OrderTabs } from './order-tabs';

const STATES = ['open', 'closed'] as const;
type Asking = { event: 'SHIP' | 'CANCEL'; parcel: HouseholdParcelDto };

/** The household's retail parcels (ADR-0030): whom to call, what to pack, and the next step of each. */
export function StudioRetail({ client }: { client?: RetailClient }) {
  const t = useTranslations('studio.retail');
  const api = client ?? retailClient();
  const [filter, setFilter] = useState<(typeof STATES)[number]>('open');
  const fetchPage = useCallback(
    (cursor?: string) => api.householdParcels(filter, cursor),
    [api, filter],
  );
  const { rows, next, state, load } = useRetailPages(fetchPage);
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<'stale' | 'actionFailed' | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [text, setText] = useState('');
  const [short, setShort] = useState(false);

  const advance = async (parcel: HouseholdParcelDto, body: AdvanceParcelRequest) => {
    setBusy(parcel.id);
    setFailure(null);
    setAsking(null);
    try {
      await api.advanceParcel(parcel.id, parcel.version, body);
      notify.success(t(`done.${body.event}`));
    } catch (error) {
      const changed = error instanceof ApiError && [409, 412].includes(error.status);
      setFailure(changed ? 'stale' : 'actionFailed');
    }
    await load();
    setBusy(null);
  };
  const ask = (event: Asking['event'], parcel: HouseholdParcelDto) => {
    setText('');
    setShort(false);
    setAsking({ event, parcel });
  };
  const confirm = () => {
    if (!asking) return;
    const value = text.trim();
    if (asking.event === 'SHIP')
      return void advance(asking.parcel, {
        event: 'SHIP',
        ...(value && { shippingNote: value }),
      });
    if (value.length < 3) return setShort(true);
    void advance(asking.parcel, { event: 'CANCEL', reason: value });
  };

  return (
    <div className="mx-auto flex max-w-editorial flex-col gap-6 px-gutter py-8 pb-24 md:pb-12">
      <OrderTabs current="retail" />
      <header className="flex max-w-prose-vn flex-col gap-2">
        <h1 className="text-h2">{t('title')}</h1>
        <p className="text-ash">{t('lead')}</p>
      </header>
      <fieldset className="flex gap-2">
        <legend className="sr-only">{t('tabs')}</legend>
        {STATES.map((value) => (
          <Button
            key={value}
            size="sm"
            variant="ghost"
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
            className={cn('min-h-11', filter === value && 'bg-clay/12 text-clay-ink')}
          >
            {t(value)}
          </Button>
        ))}
      </fieldset>
      {failure ? <FormAlert tone="error">{t(failure)}</FormAlert> : null}

      {state === 'loading' ? (
        <ListSkeleton label={t('loading')} className="" rows={3} withHeader={false} />
      ) : state === 'signed-out' ? (
        <p>{t('signIn')}</p>
      ) : state === 'failed' ? (
        <ErrorState message={t('failed')} onRetry={() => void load()} />
      ) : rows.length === 0 ? (
        <EmptyState
          illustration="scroll"
          title={t(filter === 'open' ? 'empty' : 'emptyClosed')}
          description={filter === 'open' ? t('emptyHint') : undefined}
          action={
            <Link href="/studio/san-pham" className={buttonVariants({ variant: 'secondary' })}>
              {t('products')}
            </Link>
          }
        />
      ) : (
        <ul className="grid gap-4 lg:grid-cols-2" data-testid="studio-retail">
          {rows.map((parcel) => (
            <li key={parcel.id}>
              <ParcelCard
                parcel={parcel}
                busy={busy === parcel.id}
                onAdvance={(event) => void advance(parcel, { event })}
                onAsk={(event) => ask(event, parcel)}
              />
            </li>
          ))}
        </ul>
      )}
      {next ? (
        <Button variant="secondary" className="self-start" onClick={() => void load(next)}>
          {t('more')}
        </Button>
      ) : null}

      <ConfirmDialog
        open={asking !== null}
        title={
          asking
            ? t(asking.event === 'SHIP' ? 'shipTitle' : 'cancelTitle', {
                code: asking.parcel.orderCode,
              })
            : ''
        }
        tone={asking?.event === 'CANCEL' ? 'seal' : 'primary'}
        confirmLabel={t(asking?.event === 'CANCEL' ? 'cancel' : 'ship')}
        cancelLabel={t('back')}
        onConfirm={confirm}
        onClose={() => setAsking(null)}
      >
        {asking?.event === 'SHIP' ? (
          <TextField
            label={t('shipNote')}
            hint={t('shipHint')}
            maxLength={300}
            className="h-11"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        ) : (
          <TextAreaField
            label={t('cancelReason')}
            hint={t('cancelHint')}
            maxLength={500}
            className="h-auto min-h-20"
            value={text}
            error={short && text.trim().length < 3 ? t('cancelShort') : undefined}
            onChange={(event) => setText(event.target.value)}
          />
        )}
      </ConfirmDialog>
    </div>
  );
}

function ParcelCard({
  parcel,
  busy,
  onAdvance,
  onAsk,
}: {
  parcel: HouseholdParcelDto;
  busy: boolean;
  onAdvance: (event: 'ACCEPT' | 'DELIVER') => void;
  onAsk: (event: 'SHIP' | 'CANCEL') => void;
}) {
  const t = useTranslations('studio.retail');
  const locale = useLocale();
  const format = useFormatter();
  const { contact, status } = parcel;
  const amount = format.number(parcel.subtotalVnd, 'vnd');
  const open = status === 'NEW' || status === 'PREPARING';
  return (
    <Card className="flex h-full flex-col gap-4 p-5" aria-busy={busy}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-mono text-body font-medium tracking-wide text-ink">
            {parcel.orderCode}
          </h2>
          {parcel.placedAt ? (
            <p className="text-small text-ash">
              {t('placedAt', { time: format.dateTime(new Date(parcel.placedAt), 'stamp') })}
            </p>
          ) : null}
        </div>
        <ParcelStatusBadge status={status} />
      </div>

      <ul className="flex flex-col gap-3">
        {parcel.items.map((item) => (
          <li key={item.id} className="flex items-center gap-3 text-small">
            <ProductThumb product={item} className="w-12" />
            <span className="min-w-0 flex-1 font-medium">
              {textFor(locale, item.name, item.nameEn)}
            </span>
            <span className="tabular-nums">× {item.quantity}</span>
          </li>
        ))}
      </ul>
      {status === 'CANCELLED' ? (
        parcel.cancelReason ? (
          <p className="text-small text-ash">{parcel.cancelReason}</p>
        ) : null
      ) : (
        <p className="font-medium">{t(parcel.paid ? 'paid' : 'collect', { amount })}</p>
      )}

      {contact ? (
        <dl className="flex flex-col gap-2 border-ink/10 border-t pt-4 text-small">
          <div>
            <dt className="text-ash">{t('address')}</dt>
            <dd>
              <span className="font-medium">{contact.name}</span>
              <br />
              {[contact.addressLine, contact.ward, contact.province].filter(Boolean).join(', ')}
            </dd>
          </div>
          {contact.note ? (
            <div>
              <dt className="text-ash">{t('note')}</dt>
              <dd>“{contact.note}”</dd>
            </div>
          ) : null}
        </dl>
      ) : null}
      {parcel.shippingNote ? <p className="text-small text-ash">{parcel.shippingNote}</p> : null}

      {open || status === 'SHIPPED' ? (
        <div className="mt-auto flex flex-wrap gap-2">
          {status === 'NEW' ? (
            <Button disabled={busy} onClick={() => onAdvance('ACCEPT')}>
              {busy ? t('working') : t('accept')}
            </Button>
          ) : null}
          {status === 'PREPARING' ? (
            <Button disabled={busy} onClick={() => onAsk('SHIP')}>
              {busy ? t('working') : t('ship')}
            </Button>
          ) : null}
          {status === 'SHIPPED' ? (
            <Button disabled={busy} onClick={() => onAdvance('DELIVER')}>
              {busy ? t('working') : t('deliver')}
            </Button>
          ) : null}
          {contact?.phone ? (
            <a
              href={`tel:${contact.phone}`}
              className={cn(buttonVariants({ variant: 'secondary' }), 'px-4')}
            >
              <Phone aria-hidden className="size-4" />
              {t('call', { phone: contact.phone })}
            </a>
          ) : null}
          {open ? (
            <Button variant="ghost" disabled={busy} onClick={() => onAsk('CANCEL')}>
              {t('cancel')}
            </Button>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
