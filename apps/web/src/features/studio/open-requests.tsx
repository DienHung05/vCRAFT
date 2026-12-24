'use client';

import { QuotationApiError, type QuotationClient } from '@vcraft/api-client';
import type { CreateDirectQuotationRequest, OpenRequestDto } from '@vcraft/contracts';
import { Badge, Button, Card } from '@vcraft/ui';
import { useFormatter, useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import { ErrorState } from '@/components/states/error-state';
import { ContributionForm, type ContributionFormValues } from '@/features/rfq/contribution-form';
import { DeadlineCountdown } from '@/features/rfq/deadline-countdown';
import { DirectQuotationForm } from '@/features/rfq/direct-quotation-form';
import { Link } from '@/i18n/navigation';
import { useIdempotentAction } from '@/lib/use-idempotent-action';

/**
 * BR-05a (ADR-0029): every request that still takes offers, for the household to choose from. The ones that
 * fit it carry a "recommended" badge and come first. Only a redacted summary is shown; sending an offer makes
 * the household invited.
 */
export function OpenRequests({
  client,
  onOffered,
  headingLevel = 2,
}: {
  client: QuotationClient;
  /** Called after an offer was sent, so the page can point the household at the new invitation. */
  onOffered?: () => void;
  /** The list is the whole page at `/studio/yeu-cau-mo` (h1); the request cards below are one level deeper. */
  headingLevel?: 1 | 2;
}) {
  const Heading = headingLevel === 1 ? 'h1' : 'h2';
  const t = useTranslations('studio.invitations');
  const [rows, setRows] = useState<readonly OpenRequestDto[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      setRows(await client.listOpenRequests());
    } catch {
      setFailed(true);
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="flex flex-col gap-4" data-testid="open-requests">
      <header className="flex flex-col gap-2">
        <Heading className={headingLevel === 1 ? 'text-h2' : 'text-h3'}>{t('openTitle')}</Heading>
        <p className="text-small text-ash">{t('openLead')}</p>
      </header>
      {failed ? (
        <ErrorState message={t('openFailed')} onRetry={() => void load()} />
      ) : rows === null ? (
        <p className="text-small text-ash" role="status">
          {t('openLoading')}
        </p>
      ) : rows.length === 0 ? (
        <Card className="flex flex-col gap-2 p-4" data-testid="open-requests-empty">
          <p className="font-semibold">{t('openEmpty')}</p>
          <p className="text-small text-ash">{t('openEmptyHint')}</p>
        </Card>
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map((row) => (
            <OpenRequestRow
              key={row.id}
              row={row}
              client={client}
              open={openId === row.id}
              onToggle={() => setOpenId(openId === row.id ? null : row.id)}
              onOffered={onOffered}
              onReload={load}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

/** One open request. Its own component keeps the retained offer key independent of the other rows. */
function OpenRequestRow({
  row,
  client,
  open,
  onToggle,
  onOffered,
  onReload,
}: {
  row: OpenRequestDto;
  client: QuotationClient;
  open: boolean;
  onToggle: () => void;
  onOffered?: (() => void) | undefined;
  onReload: () => Promise<void>;
}) {
  const t = useTranslations('studio.invitations');
  const contribution = useTranslations('contribution');
  const categories = useTranslations('catalog.categories');
  const format = useFormatter();
  const category = row.category ? categories(row.category) : t('openNoCategory');
  // GH#444: one retained action per open request, so a retry of this offer keeps its key.
  const createOffer = useIdempotentAction();
  const send = async (create: () => Promise<unknown>) => {
    try {
      await create();
    } catch (error) {
      throw new Error(
        error instanceof QuotationApiError && error.code === 'RFQ_CAPACITY_EXCEEDED'
          ? contribution('capacityExceeded')
          : contribution('sendFailed'),
      );
    }
    onOffered?.();
    await onReload();
  };
  const sendContribution = (values: ContributionFormValues) =>
    send(() =>
      createOffer([row.id, values], (options) =>
        client.createContribution(row.id, values, options),
      ),
    );
  const sendQuotation = (values: CreateDirectQuotationRequest) =>
    send(() =>
      createOffer([row.id, values], (options) =>
        client.createDirectQuotation(row.id, values, options),
      ),
    );
  return (
    <li>
      <Card className="flex flex-col gap-2 p-4">
        <div className="flex items-start justify-between gap-3">
          <h3 className="min-w-0 text-h3 break-words">
            {t('openRequest', {
              category,
              quantity: format.number(row.quantity),
              unit: row.unit,
            })}
          </h3>
          {row.recommended ? (
            <Badge tone="clay" className="shrink-0" title={t('openRecommendedHint')}>
              {t('openRecommended')}
            </Badge>
          ) : null}
        </div>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-small text-ash">
          <span>
            {t('deadline')}:{' '}
            <time dateTime={row.biddingClosesAt}>
              {format.dateTime(new Date(row.biddingClosesAt), 'short')}
            </time>
          </span>
          <DeadlineCountdown until={row.biddingClosesAt} />
        </p>
        <p className="text-small text-ash">
          {t('requiredBy')}:{' '}
          <time dateTime={row.requiredBy}>
            {format.dateTime(new Date(row.requiredBy), 'short')}
          </time>
        </p>
        <p className="text-small text-ash">{t(row.coordinated ? 'openByBoard' : 'openByBuyer')}</p>
        {row.invited ? (
          <Link
            href={{ pathname: '/studio/de-xuat-tham-gia/[id]', params: { id: row.id } }}
            className="min-h-11 self-start py-2 text-small text-clay underline underline-offset-4"
          >
            {t('openInvited')}
          </Link>
        ) : (
          <Button
            type="button"
            variant="secondary"
            className="min-h-11 self-start"
            aria-expanded={open}
            onClick={onToggle}
          >
            {open ? t('openHide') : t(row.coordinated ? 'openOffer' : 'openQuote')}
          </Button>
        )}
        {!open || row.invited ? null : row.coordinated ? (
          <ContributionForm
            rfqCode={category}
            quantity={row.quantity}
            unit={row.unit}
            biddingClosesAt={row.biddingClosesAt}
            requiredBy={row.requiredBy}
            onSubmit={sendContribution}
          />
        ) : (
          <DirectQuotationForm
            rfqCode={category}
            quantity={row.quantity}
            unit={row.unit}
            biddingClosesAt={row.biddingClosesAt}
            requiredBy={row.requiredBy}
            quotation={null}
            onSubmit={sendQuotation}
            // Nothing to withdraw yet: once sent, the quotation is managed from the invitation.
            onWithdraw={async () => {}}
          />
        )}
      </Card>
    </li>
  );
}
